import { getOutputMinLovelace, MeshTxBuilder, resolveSlotNo, resolveTxHash, type UTxO } from '@meshsdk/core'
import { deserializeTx } from '@meshsdk/core-cst'
import type { AdaQuote } from '../src/domain/adaQuote'
import type { Blockchain } from './blockchain'
import { ApiError, cents, type Store } from './store'
import { outputKey, paymentAddress, readOutputRefs, signedByWallet } from './walletInputs'

type Draft = { unsignedTx: string; signer: string; hash: string; expiresAt: number }
type Donation = { txHash: string; amountLovelace: number; source: 'lace' | 'direct' }
type Transfers = NonNullable<Awaited<ReturnType<Blockchain['transactionTransfers']>>>

function paymentKeys(transfers: Transfers) {
  return [...new Set(transfers.inputs.flatMap(input => {
    if (input.reference || input.collateral) return []
    try { return [paymentAddress(input.address).credential.hash.toString()] }
    catch { return [] }
  }))]
}

export class LibraryDonations {
  private readonly drafts = new Map<string, Draft>()
  private syncing?: Promise<void>
  private lastRead = 0
  private syncError = false

  constructor(private store: Store, private chain: Blockchain, private receivingAddress: () => Promise<string>,
    private quote: () => Promise<AdaQuote | null>) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS library_donations (
      network TEXT NOT NULL, recipient TEXT NOT NULL, tx_hash TEXT NOT NULL,
      amount INTEGER NOT NULL, source TEXT NOT NULL, block_height INTEGER NOT NULL, tx_index INTEGER NOT NULL, payer_keys TEXT,
      PRIMARY KEY (network, recipient, tx_hash))`)
    const columns = store.db.query<{ name: string }, []>('PRAGMA table_info(library_donations)').all()
    if (!columns.some(column => column.name === 'payer_keys')) store.db.exec('ALTER TABLE library_donations ADD COLUMN payer_keys TEXT')
  }

  private async address() {
    if (!this.chain.provider) throw new ApiError(503, 'A rede Cardano da Biblioteca está indisponível.')
    return paymentAddress(await this.receivingAddress()).address
  }

  async status(viewer?: string) {
    const recipient = await this.address()
    if (!this.syncing && Date.now() - this.lastRead >= 10_000) {
      this.syncing = this.sync(recipient).then(() => { this.syncError = false }, () => { this.syncError = true })
        .finally(() => { this.lastRead = Date.now(); this.syncing = undefined })
    }
    await this.syncing
    const donations = this.store.db.query<Donation, [string, string]>(`SELECT tx_hash AS txHash, amount AS amountLovelace, source FROM library_donations
      WHERE network=? AND recipient=? ORDER BY block_height DESC,tx_index DESC LIMIT 20`).all(this.chain.network, recipient)
    const totals = this.store.db.query<{ count: number; totalLovelace: number }, [string, string]>(`SELECT COUNT(*) AS count,
      COALESCE(SUM(amount),0) AS totalLovelace FROM library_donations WHERE network=? AND recipient=?`).get(this.chain.network, recipient)!
    const mine = viewer ? await this.personalHistory(recipient, paymentAddress(viewer).credential.hash.toString()) : null
    return { recipient, network: this.chain.network, donations, ...totals, mine, syncError: this.syncError }
  }

  private async personalHistory(recipient: string, signer: string) {
    const { network } = this.chain
    const existing = this.store.db.query<{ hash: string }, [string, string]>(`SELECT tx_hash AS hash FROM library_donations
      WHERE network=? AND recipient=? AND payer_keys IS NULL ORDER BY block_height DESC,tx_index DESC LIMIT 5`).all(network, recipient)
    for (const { hash } of existing) {
      const transfers = await this.chain.transactionTransfers(hash).catch(() => null)
      if (transfers) this.store.db.run('UPDATE library_donations SET payer_keys=? WHERE network=? AND recipient=? AND tx_hash=?',
        [JSON.stringify(paymentKeys(transfers)), network, recipient, hash])
    }
    return this.store.db.query<Donation, [string, string, string]>(`SELECT tx_hash AS txHash, amount AS amountLovelace, source
      FROM library_donations WHERE network=? AND recipient=? AND EXISTS (SELECT 1 FROM json_each(payer_keys) WHERE value=?)
      ORDER BY block_height DESC,tx_index DESC`).all(network, recipient, signer)
  }

  private async sync(recipient: string) {
    const { network } = this.chain
    const cursorKey = `library-donation-cursor:${network}:${recipient}`
    const cursor = this.store.get(cursorKey) ?? '0:0'
    const transactions = await this.chain.addressTransactions(recipient, cursor)
    for (const entry of transactions) {
      const position = `${entry.block_height}:${entry.tx_index}`
      if (position === cursor) continue
      const status = await this.chain.transactionStatus(entry.tx_hash)
      if (status !== 'confirmed' && status !== 'failed') break
      if (status === 'confirmed') {
        const transfers = await this.chain.transactionTransfers(entry.tx_hash)
        if (!transfers) break
        const isOwnSpend = transfers.inputs.some(input => !input.reference && !input.collateral && input.address === recipient)
        if (!isOwnSpend) {
          const amount = transfers.outputs.filter(output => output.address === recipient && !output.collateral)
            .reduce((total, output) => total + Number(output.amount.find(asset => asset.unit === 'lovelace')?.quantity ?? 0), 0)
          if (Number.isSafeInteger(amount) && amount > 0) this.store.db.run(`INSERT OR IGNORE INTO library_donations
            (network,recipient,tx_hash,amount,source,block_height,tx_index,payer_keys) VALUES(?,?,?,?,?,?,?,?)`,
          [network, recipient, entry.tx_hash, amount, this.store.get(`library-lace:${network}:${entry.tx_hash}`) ? 'lace' : 'direct',
            entry.block_height, entry.tx_index, JSON.stringify(paymentKeys(transfers))])
        }
      }
      this.store.set(cursorKey, position)
    }
  }

  async prepare(body: Record<string, unknown>) {
    const recipient = await this.address()
    const provider = this.chain.provider!
    if (typeof body.address !== 'string') throw new ApiError(400, 'Conecte a Lace para doar.')
    const { address, credential } = paymentAddress(body.address)
    if (address === recipient) throw new ApiError(400, 'Use uma carteira diferente da carteira que recebe as doações.')
    const amountCents = cents(body.amountBrl)
    const quote = await this.quote()
    if (!quote) throw new ApiError(503, 'A cotação de ADA em reais está indisponível. Tente novamente.')
    if (body.brlPerAda !== quote.brlPerAda) throw new ApiError(409, 'A cotação mudou. Confira o novo valor e confirme novamente.')
    const amountLovelace = Math.round(amountCents / 100 / quote.brlPerAda * 1_000_000)
    if (!Number.isSafeInteger(amountLovelace) || amountLovelace <= 0) throw new ApiError(400, 'Valor inválido para a doação.')
    const refs = readOutputRefs(body.utxos)
    const keys = new Set(refs.map(outputKey))
    const now = Date.now()
    for (const [id, draft] of this.drafts) if (draft.expiresAt <= now) this.drafts.delete(id)
    if (this.drafts.size >= 64) throw new ApiError(429, 'Há muitas doações sendo preparadas. Aguarde e tente novamente.')

    let unsignedTx: string
    const expiresAt = now + 5 * 60_000
    try {
      const [protocol, live] = await Promise.all([provider.fetchProtocolParameters(), provider.fetchAddressUTxOs(address)])
      let funds = live.filter(output => keys.has(outputKey(output.input)) && !output.output.scriptRef)
      if (!funds.length && refs.length) {
        const historical = (await Promise.all([...new Set(refs.map(ref => ref.txHash))].map(hash => provider.fetchUTxOs(hash).catch(() => [])))).flat()
        const addresses = [...new Set(historical.filter(output => keys.has(outputKey(output.input)) && !output.output.scriptRef)
          .map(output => output.output.address))].filter(candidate => candidate !== address && candidate !== recipient)
        const current: UTxO[][] = await Promise.all(addresses.map(candidate => provider.fetchAddressUTxOs(candidate)))
        funds = current.flat().filter(output => keys.has(outputKey(output.input)) && !output.output.scriptRef)
      }
      if (!funds.length) throw new ApiError(409, 'A Lace não informou fundos disponíveis. Confira a conta e a rede indicada no Ajuri.')
      const assets = [{ unit: 'lovelace', quantity: String(amountLovelace) }]
      const minimum = getOutputMinLovelace({ address: recipient, amount: assets }, protocol.coinsPerUtxoSize)
      if (BigInt(amountLovelace) < minimum) throw new ApiError(400, `A Cardano exige pelo menos ${(Number(minimum) / 1_000_000).toLocaleString('pt-BR')} tADA por envio. Aumente o valor em reais.`)
      unsignedTx = await new MeshTxBuilder({ fetcher: provider }).setNetwork(this.chain.network).protocolParams(protocol)
        .txOut(recipient, assets).changeAddress(address).requiredSignerHash(credential.hash.toString())
        .invalidHereafter(Number(resolveSlotNo(this.chain.network, expiresAt))).selectUtxosFrom(funds).complete()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(409, 'Não foi possível preparar a doação. Confira se a Lace tem tADA disponível para o valor e a taxa.')
    }
    const id = crypto.randomUUID()
    const hash = resolveTxHash(unsignedTx)
    this.drafts.set(id, { unsignedTx, signer: credential.hash.toString(), hash, expiresAt })
    const isFirstDonation = (await this.personalHistory(recipient, credential.hash.toString())).length === 0
    return { id, unsignedTx, amountLovelace, feeLovelace: deserializeTx(unsignedTx).body().fee().toString(), isFirstDonation }
  }

  async submit(body: Record<string, unknown>) {
    const id = typeof body.id === 'string' ? body.id : ''
    const draft = this.drafts.get(id)
    if (!draft || draft.expiresAt <= Date.now()) throw new ApiError(409, 'Prepare a doação novamente para assinar.')
    if (typeof body.witnesses !== 'string' || body.witnesses.length > 40_000) throw new ApiError(400, 'Assinatura da Lace inválida.')
    const signed = signedByWallet(draft.unsignedTx, body.witnesses, draft.hash, draft.signer)
    this.store.set(`library-lace:${this.chain.network}:${draft.hash}`, '1')
    try {
      const hash = await this.chain.provider!.submitTx(signed)
      if (hash !== draft.hash) throw new Error('Hash divergente')
      this.drafts.delete(id)
      return { txHash: hash }
    } catch {
      if (await this.chain.transactionStatus(draft.hash).catch(() => 'missing') === 'confirmed') return { txHash: draft.hash }
      throw new ApiError(502, 'Não foi possível confirmar o envio. Confira a atividade da Lace antes de tentar de novo.')
    }
  }
}
