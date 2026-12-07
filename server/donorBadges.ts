import { ForgeScript, MeshTxBuilder, resolveScriptHash, resolveSlotNo, resolveTxHash, stringToHex } from '@meshsdk/core'
import type { Blockchain } from './blockchain'
import type { LocalPreviewWallet } from './localWallet'
import { ApiError, sha256, type Store } from './store'
import { badgeArtwork, badgeKinds, type BadgeKind, type BadgeResponse } from '../src/domain/badges'
import { badgeWalletOwner } from './achievements'

type Award = {
  campaign: string; title: string; supporter: string; claimed_by: string | null
  unit: string | null; tx_hash: string | null; signed_tx: string | null; expires_at: number | null
  mint_input: string | null; confirmed: number; kind: BadgeKind; rank: number | null; scope: string
}

export class DonorBadges {
  private issuing = false

  constructor(private store: Store, private chain: Blockchain, private issuer?: LocalPreviewWallet) {}

  list(username: string, supporter: string | null): BadgeResponse {
    if (supporter && badgeWalletOwner(this.store, this.chain.network, supporter) !== username) supporter = null
    const badges = this.store.db.query<Award, [string, string, string | null]>(
      'SELECT campaign,title,kind,rank,unit,tx_hash,confirmed FROM donor_badges WHERE network=? AND (claimed_by=? OR (claimed_by IS NULL AND supporter=?)) ORDER BY earned_at DESC, rowid DESC',
    ).all(this.chain.network, username, supporter)
    return {
      canIssue: Boolean(this.issuer && this.chain.provider),
      walletConnected: supporter !== null,
      badges: badges.map(row => ({ campaign: row.campaign, title: row.title, kind: row.kind, rank: row.rank, unit: row.unit, txHash: row.tx_hash, confirmed: Boolean(row.confirmed) })),
    }
  }

  async claim(campaign: string, username: string, wallet: { address: string; credential: { hash: { toString(): string } } } | null) {
    if (!this.issuer || !this.chain.provider) throw new ApiError(503, 'A emissão de NFTs ainda não está habilitada neste ambiente.')
    if (this.issuing) throw new ApiError(409, 'Outra emissão está em andamento. Tente novamente em instantes.')
    this.issuing = true
    try {
      const { network, provider } = this.chain
      const key = [campaign, network] as const
      const badge = this.store.db.query<Award, [string, string]>(
        'SELECT * FROM donor_badges WHERE campaign=? AND network=?',
      ).get(...key)
      const signer = wallet?.credential.hash.toString()
      const walletOwner = signer ? badgeWalletOwner(this.store, network, signer) : undefined
      if (!badge || badge.claimed_by && badge.claimed_by !== username ||
        !badge.claimed_by && (badge.supporter !== signer || walletOwner && walletOwner !== username)) {
        throw new ApiError(404, 'Badge indisponível para esta conta e carteira.')
      }
      if (badge.confirmed) return
      if (badge.tx_hash && badge.signed_tx && badge.expires_at) {
        const status = await this.chain.transactionStatus(badge.tx_hash)
        if (status === 'confirmed') {
          this.store.db.run('UPDATE donor_badges SET confirmed=1,signed_tx=NULL WHERE campaign=? AND network=?', [...key])
          return
        }
        if (status === 'awaiting') return
        if (Date.now() < badge.expires_at) {
          await this.submit(badge.signed_tx)
          return
        }
        // Keep the same signed transaction through the indexer's confirmation window.
        if (Date.now() < badge.expires_at + 120_000) return
      }
      if (!wallet || walletOwner && walletOwner !== username ||
        badge.kind !== 'support' && walletOwner !== username || badge.supporter && badge.supporter !== signer) {
        throw new ApiError(409, badge.supporter
          ? 'Reconecte a carteira associada ao badge para emitir o NFT.'
          : 'Conecte uma carteira Cardano vinculada à sua conta para emitir o NFT.')
      }
      const issuer = await this.issuer.get()
      const address = await issuer.getChangeAddress()
      const funds = (await issuer.getUtxos()).filter(item => !item.output.scriptRef && item.output.amount.every(asset => asset.unit === 'lovelace'))
      if (!funds.length) throw new ApiError(503, 'A carteira emissora precisa de tADA para emitir o badge.')
      const inputKey = ({ input }: (typeof funds)[number]) => `${input.txHash}#${input.outputIndex}`
      const reserved = new Set(this.store.db.query<{ mint_input: string }, [string]>(
        'SELECT mint_input FROM donor_badges WHERE network=? AND mint_input IS NOT NULL',
      ).all(network).map(row => row.mint_input))
      const available = funds.filter(item => !reserved.has(inputKey(item)))
      // Rebuilds must spend the same input, so a late confirmation cannot mint a second copy.
      const anchor = badge.mint_input ? funds.find(item => inputKey(item) === badge.mint_input) : available[0]
      if (!anchor) throw new ApiError(409, 'A entrada reservada ainda está indisponível. Confira a emissão mais tarde.')
      const script = ForgeScript.withOneSignature(address)
      const policy = resolveScriptHash(script)
      const name = (badge.kind === 'support' ? 'AjuriTop1-' : 'AjuriBadge-') + sha256(campaign).slice(0, 20)
      const unit = policy + stringToHex(name)
      if (badge.unit && badge.unit !== unit) throw new ApiError(409, 'A carteira emissora deste badge mudou.')
      const expires = Date.now() + 600_000
      const image = 'data:image/svg+xml;base64,' + Buffer.from(badgeArtwork(badge.kind)).toString('base64')
      const unsigned = await new MeshTxBuilder({ fetcher: provider })
        .protocolParams(await provider.fetchProtocolParameters()).setNetwork(network)
        .txIn(anchor.input.txHash, anchor.input.outputIndex, anchor.output.amount, address)
        .mint('1', policy, stringToHex(name)).mintingScript(script)
        .txOut(wallet.address, [{ unit, quantity: '1' }])
        .metadataValue(721, { [policy]: { [name]: {
          name: badgeKinds[badge.kind].name, image: image.match(/.{1,64}/g), mediaType: 'image/svg+xml',
          ...(badge.kind === 'support' ? { campaign } : { achievement: badge.kind }),
          ...(badge.rank === null ? {} : { rank: badge.rank, month: badge.scope }),
        } } })
        .invalidHereafter(Number(resolveSlotNo(network, expires))).changeAddress(address)
        .selectUtxosFrom(available.filter(item => inputKey(item) !== inputKey(anchor))).complete()
      const signed = await issuer.signTx(unsigned, false)
      const saved = this.store.db.run(
        'UPDATE donor_badges SET claimed_by=?,supporter=?,unit=?,tx_hash=?,signed_tx=?,expires_at=?,mint_input=? WHERE campaign=? AND network=? AND tx_hash IS ? AND confirmed=0',
        [username, signer!, unit, resolveTxHash(signed), signed, expires, inputKey(anchor), ...key, badge.tx_hash],
      )
      if (!saved.changes) throw new ApiError(409, 'A emissão mudou. Atualize o badge e tente novamente.')
      await this.submit(signed)
    } finally {
      this.issuing = false
    }
  }

  private async submit(signed: string) {
    try { await this.chain.provider!.submitTx(signed) }
    catch { throw new ApiError(502, 'Envio ainda sem confirmação. Use Verificar emissão para acompanhar ou reenviar a mesma transação.') }
  }
}
