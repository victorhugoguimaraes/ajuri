import { expect, test } from 'bun:test'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, MeshWallet, resolveTxHash, stringToHex } from '@meshsdk/core'
import { deserializeTx } from '@meshsdk/core-cst'
import { Blockchain } from './blockchain'
import { DonorBadges } from './donorBadges'
import { Store } from './store'
import { linkBadgeWallet, updateAchievements } from './achievements'
import { badgeArtwork } from '../src/domain/badges'
import type { LocalPreviewWallet } from './localWallet'
import { walletIdentity } from './vault'

test('emite um NFT para a carteira doadora e reenvia a mesma transação até confirmar', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preview')
    const issuer = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
    const donor = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
    await Promise.all([issuer.init(), donor.init()])
    const issuerAddress = await issuer.getChangeAddress()
    const address = await donor.getChangeAddress()
    const { signer } = walletIdentity(address)
    const wallet = { address, credential: { hash: signer } }
    const input = { txHash: 'a'.repeat(64), outputIndex: 0 }
    issuer.getUtxos = async () => [{ input, output: { address: issuerAddress, amount: [{ unit:'lovelace', quantity:'20000000' }] } }]
    const sent: string[] = []
    let confirmed = false
    chain.transactionStatus = async () => confirmed ? 'confirmed' : 'missing'
    chain.provider = {
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      fetchUTxOs: async () => issuer.getUtxos(),
      submitTx: async (signed: string) => { sent.push(signed); return resolveTxHash(signed) },
    } as never
    const badges = new DonorBadges(store, chain, { get: async () => issuer } as LocalPreviewWallet)
    store.db.run('INSERT INTO donor_badges(campaign,network,supporter,title) VALUES(?,?,?,?)', ['aurora-biblioteca','preview',signer,'Biblioteca'])
    await expect(badges.claim('aurora-biblioteca', 'outra-pessoa', null)).rejects.toThrow('indisponível')
    await badges.claim('aurora-biblioteca', 'doador', wallet)
    const [pending] = badges.list('doador', signer).badges
    expect(pending.confirmed).toBe(false)
    const tx = deserializeTx(sent[0])
    expect(tx.body().mint()?.get(pending.unit as never)).toBe(1n)
    expect(tx.body().outputs().find(output => output.address().toBech32() === address)?.amount().multiasset()?.get(pending.unit as never)).toBe(1n)
    expect(tx.witnessSet().vkeys()?.values().length).toBe(1)
    await badges.claim('aurora-biblioteca', 'doador', null)
    expect(sent).toEqual([sent[0], sent[0]])
    confirmed = true
    await badges.claim('aurora-biblioteca', 'doador', null)
    expect(badges.list('doador', null).badges).toMatchObject([{ confirmed: true }])
    expect(badges.list('outra-pessoa', signer).badges).toHaveLength(0)
    expect(sent).toHaveLength(2)

    linkBadgeWallet(store, 'preview', 'doador', signer)
    store.db.run('INSERT INTO campaign_comments(campaign,username,body,created_at) VALUES(?,?,?,?)',
      ['aurora-biblioteca', 'doador', 'Olá!', '2026-12-02T00:00:00.000Z'])
    updateAchievements(store, 'preview', 'doador')
    const achievement = badges.list('doador', signer).badges.find(badge => badge.kind === 'first_comment')!
    await expect(badges.claim(achievement.campaign, 'outra-pessoa', wallet)).rejects.toThrow('indisponível')
    issuer.getUtxos = async () => [{ input: { ...input, outputIndex: 1 }, output: { address: issuerAddress, amount: [{ unit:'lovelace', quantity:'20000000' }] } }]
    await badges.claim(achievement.campaign, 'doador', wallet)
    const minted = badges.list('doador', signer).badges.find(badge => badge.kind === 'first_comment')!
    expect(minted.unit).not.toBe(pending.unit)
    const achievementTx = deserializeTx(sent[2])
    expect(achievementTx.body().mint()?.get(minted.unit as never)).toBe(1n)
    const image = 'data:image/svg+xml;base64,' + Buffer.from(badgeArtwork('first_comment')).toString('base64')
    expect(achievementTx.auxiliaryData()?.toCbor()).toContain(stringToHex(image.slice(0, 64)))
  } finally { store.db.close() }
})
