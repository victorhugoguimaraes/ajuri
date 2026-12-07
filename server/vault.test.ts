import { expect, spyOn, test } from 'bun:test'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, MeshWallet, resolveTxHash, type UTxO } from '@meshsdk/core'
import { Address, deserializeTx, toTxUnspentOutput } from '@meshsdk/core-cst'
import { CampaignVault, walletIdentity } from './vault'
import { Blockchain } from './blockchain'
import { Store } from './store'
import type { VaultAction } from '../src/domain/vault'
import { createApi } from './app'
import { vaultScript } from './vaultTransactions'

test('retoma envio persistido com o mesmo corpo e rejeita outra carteira', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preview')
    const organizer = 'addr_test1qpes2yu0mwltmztfwnj22kgmehn5gyp65cdmr4ep6q8wx5gncfyw6paqyhkla9fzh5y8v9rx0g8p362298fc898uajjs44fy5k'
    const community = 'addr_test1qzh2dmzerkmdj2ftphzaewwl8zx0jnzwcs0dlu89lha9czgu6whrsupe0u5e3ncnsde3mxtes6gg3ut2dx5x58r46ctsafg7jh'
    const signer = walletIdentity(organizer).signer
    const other = walletIdentity(community).signer
    const script = vaultScript(signer, other)
    const txHash = 'a'.repeat(64), sent: string[] = []
    chain.provider = { submitTx: async (body: string) => { sent.push(body); return txHash } } as never
    chain.transactionStatus = async () => 'missing'
    store.set(`vault-v1-preview-${script.hash}`, JSON.stringify({ receipts: [], pending: {
      id: 'persisted', action: 'fund', signer, txHash, signedTx: '00', expiresAt: Date.now() + 60000,
    } }))
    const vault = new CampaignVault(store, chain, organizer, community)
    expect((await vault.status()).pending).toMatchObject({ id: 'persisted', demo: false, txHash })
    expect(vault.demoPending('persisted')).toBe(false)
    await expect(vault.submit({ id: 'persisted' }, { signer: other, area: 'support' })).rejects.toThrow('carteira que preparou')
    expect(sent).toHaveLength(0)
    await expect(vault.submit({ id: 'persisted' }, { signer, area: 'support' })).resolves.toEqual({ action: 'fund', txHash })
    expect(sent).toEqual(['00'])
  } finally { store.db.close() }
})

test('login no cofre exige assinatura única e não abre a gestão', async () => {
  const store = new Store(':memory:')
  try {
    const origin = 'http://localhost:5173'
    const chain = new Blockchain(store, '', 'preprod')
    const vault = new CampaignVault(store, chain)
    const app = createApi(store, chain, 'teste', origin, undefined, vault)
    const cookies = new Map<string, string>()
    async function request(path: string, body?: unknown) {
      const response = await app(new Request(origin + '/api' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Origin: origin, Cookie: [...cookies.values()].join('; ') },
        body: body === undefined ? undefined : JSON.stringify(body),
      }))
      const cookie = response.headers.get('set-cookie')?.split(';')[0]
      if (cookie) cookies.set(cookie.split('=')[0], cookie)
      return { status: response.status, data: await response.json() }
    }
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
    await wallet.init()
    const bech32 = await wallet.getChangeAddress()
    const address = Address.fromBech32(bech32).toBytes()
    const challenge = await request('/vault/wallet/challenge', { address })
    expect(challenge.status).toBe(200)
    expect((await request('/vault')).data.walletAddress).toBeNull()
    expect((await request('/vault/prepare', {})).status).toBe(401)

    const signature = await wallet.signData(challenge.data.message, bech32)
    expect(await request('/vault/wallet/verify', { signature })).toMatchObject({ status: 200, data: { address: bech32 } })
    expect((await request('/vault')).data.walletAddress).toBe(bech32)
    expect((await request('/state')).data.session.authenticated).toBe(false)
    expect((await request('/records', {})).status).toBe(401)
    expect((await request('/vault/prepare', { action: 'reference' })).status).toBe(403)
    expect((await request('/vault/manage/prepare', { action: 'reference' })).status).toBe(401)
    expect((await request('/vault/wallet/verify', { signature })).status).toBe(401)
    expect((await request('/login', { username: 'admin', password: 'teste' })).status).toBe(200)
    expect((await request('/vault')).data.walletAddress).toBeNull()
    const adminChallenge = await request('/vault/wallet/challenge', { address })
    const adminSignature = await wallet.signData(adminChallenge.data.message, bech32)
    expect((await request('/vault/wallet/verify', { signature: adminSignature })).status).toBe(200)
    expect((await request('/vault/manage/prepare', { action: 'fund' })).status).toBe(403)

    expect((await request('/vault/wallet/logout', {})).status).toBe(200)
    expect((await request('/vault')).data.walletAddress).toBeNull()
    expect((await request('/vault/submit', {})).status).toBe(401)
  } finally {
    store.db.close()
  }
})

test.each(['biblioteca', 'nova campanha'])('cofre de %s publica a referência, exige duas carteiras e confirma a liberação', async kind => {
  const store = new Store(':memory:')
  const chain = new Blockchain(store, '', 'preprod')
  let now = Date.now()
  const clock = spyOn(Date, 'now').mockImplementation(() => now)
  try {
    const wallets = await Promise.all([0, 1].map(async () => {
      const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
      await wallet.init()
      return wallet
    }))
    const [organizer, community] = await Promise.all(wallets.map(wallet => wallet.getChangeAddress()))
    const unspent: UTxO[] = [organizer, community].flatMap((address, index) => [
      { input: { txHash: String(index + 1).repeat(64), outputIndex: 0 }, output: { address, amount: [{ unit: 'lovelace', quantity: '80000000' }] } },
      { input: { txHash: String(index + 1).repeat(64), outputIndex: 1 }, output: { address, amount: [{ unit: 'lovelace', quantity: '5000000' }] } },
    ])
    const confirmed = new Map<string, UTxO[]>()
    const submitted = new Map<string, string>()
    chain.transactionStatus = async hash => confirmed.has(hash) ? 'confirmed' : 'missing'
    chain.provider = {
      fetchUTxOs: async (hash: string) => confirmed.get(hash) ?? unspent.filter(item => item.input.txHash === hash),
      fetchAddressUTxOs: async (address: string) => unspent.filter(item => item.output.address === address),
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [{ tag: 'SPEND', index: 0, budget: { mem: 300000, steps: 100000000 } }],
      submitTx: async (signed: string) => {
        const hash = resolveTxHash(signed)
        submitted.set(hash, signed)
        return hash
      },
    } as never
    const campaignId = kind === 'nova campanha' ? crypto.randomUUID() : undefined
    const origin = 'http://localhost:5173'
    const handler = createApi(store, chain, 'teste')
    function browser() {
      const cookies = new Map<string, string>()
      return async (path: string, body?: unknown) => {
        const response = await handler(new Request(origin + '/api' + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { Origin: origin, Cookie: [...cookies.values()].join('; ') },
          body: body === undefined ? undefined : JSON.stringify(body),
        }))
        const cookie = response.headers.get('set-cookie')?.split(';')[0]
        if (cookie) cookies.set(cookie.split('=')[0], cookie)
        return { status: response.status, data: await response.json() }
      }
    }
    const creator = browser()
    const guest = browser()
    const base = `/vault/campaigns/${campaignId}`
    if (campaignId) {
      await creator('/register', { name: 'Marina', username: 'marina', password: 'senha-de-teste' })
      expect((await creator('/campaigns', { id: campaignId, title: 'Horta', place: 'Jardim Aurora', category: 'Outros', description: 'Horta comunitária', goal: 500 })).status).toBe(201)
      store.db.run('UPDATE created_campaigns SET vault_version=1 WHERE id=?', [campaignId])
      expect((await creator(`${base}/configure`, { communityAddress: community })).status).toBe(401)
      expect((await guest(`${base}/configure`, { communityAddress: community })).status).toBe(404)
      const challenge = await creator('/vault/wallet/challenge', { address: organizer })
      const signature = await wallets[0].signData(challenge.data.message, organizer)
      expect((await creator('/vault/wallet/verify', { signature })).status).toBe(200)
      expect((await creator(`${base}/configure`, { communityAddress: organizer })).status).toBe(400)
      expect((await creator(`${base}/configure`, { communityAddress: community })).status).toBe(200)
      expect((await creator(base)).data.next).toBe('reference')
      expect((await guest(base)).status).toBe(404)
      const keys = [organizer, community].map(address => Address.fromBech32(address).getProps().paymentPart!.hash.toString())
      expect(vaultScript(keys[0], keys[1], campaignId).address).not.toBe(vaultScript(keys[0], keys[1], crypto.randomUUID()).address)
      expect(store.createdCampaigns()).toEqual([])
    }
    const vault = new CampaignVault(store, chain, organizer, community, campaignId)
    function preparation(action: VaultAction, address: string) {
      const funds = unspent.filter(item => item.output.address === address && !item.output.scriptRef)
      return {
        action, address,
        utxos: funds.map(item => toTxUnspentOutput(item).toCbor()),
        collateral: funds.filter(item => item.output.amount[0].quantity === '5000000').map(item => toTxUnspentOutput(item).toCbor()),
      }
    }
    function prepare(action: VaultAction, address: string) {
      return vault.prepare(preparation(action, address))
    }

    async function execute(action: VaultAction, role = 0) {
      const activateOnApi = campaignId && action === 'reference'
      const request = activateOnApi ? await creator(`${base}/manage/prepare`, preparation(action, organizer)) : undefined
      if (request) expect(request.status).toBe(200)
      const draft = request?.data ?? await prepare(action, [organizer, community][role])
      const unsigned = deserializeTx(draft.unsignedTx)
      if (['organizer', 'community', 'release'].includes(action)) {
        expect(unsigned.body().referenceInputs()?.values()[0].transactionId().toString()).toBe(library)
        expect(unsigned.body().inputs().values().some(item => item.transactionId().toString() === library)).toBe(false)
      }
      const witnesses = await wallets[role].signTx(draft.unsignedTx, false, false)
      const signer = Address.fromBech32([organizer, community][role]).getProps().paymentPart!.hash.toString()
      if (action === 'fund') {
        const otherSigner = Address.fromBech32(community).getProps().paymentPart!.hash.toString()
        await expect(vault.submit({ id: draft.id, witnesses }, { signer: otherSigner, area: 'support' })).rejects.toThrow('carteira que preparou')
        await expect(vault.submit({ id: draft.id, witnesses }, { signer, area: 'management' })).rejects.toThrow('área correspondente')
      }
      if (campaignId && action === 'organizer') {
        await expect(vault.submit({ id: draft.id, witnesses }, { signer, area: 'review' })).rejects.toThrow('segunda aprovação')
      }
      const sent = activateOnApi ? await creator(`${base}/manage/submit`, { id: draft.id, witnesses }) : undefined
      if (sent) expect(sent.status).toBe(200)
      const receipt = sent?.data ?? await vault.submit({ id: draft.id, witnesses }, { signer, area: action === 'fund' ? 'support' : action === 'community' ? 'review' : 'management' })
      const readStatus = async () => activateOnApi ? (await creator(base)).data : await vault.status()
      expect(await readStatus()).toMatchObject({ pending: receipt, next: null })
      if (campaignId && action === 'reference') {
        expect(store.pendingCampaignActivations(chain.network)).toEqual([{ id: campaignId }])
        expect(store.createdCampaign(campaignId)?.status).toBe('draft')
      }
      const signed = deserializeTx(submitted.get(receipt.txHash)!)
      for (const input of signed.body().inputs().values()) {
        const index = unspent.findIndex(item => item.input.txHash === input.transactionId().toString() && item.input.outputIndex === Number(input.index()))
        if (index >= 0) unspent.splice(index, 1)
      }
      const outputs: UTxO[] = signed.body().outputs().map((output, outputIndex) => ({
        input: { txHash: receipt.txHash, outputIndex },
        output: {
          address: output.address().toBech32(),
          amount: [{ unit: 'lovelace', quantity: output.amount().coin().toString() }],
          scriptRef: output.scriptRef()?.toCbor().toString(),
          scriptHash: output.scriptRef()?.hash().toString(),
          plutusData: output.datum()?.asInlineData()?.toCbor().toString(),
        },
      }))
      confirmed.set(receipt.txHash, outputs)
      unspent.push(...outputs)
      now += 5001
      expect((await readStatus()).receipts.at(-1)).toEqual(receipt)
      if (campaignId && action === 'reference') {
        expect(store.createdCampaigns()).toMatchObject([{ id: campaignId, status: 'active' }])
        expect(store.pendingCampaignActivations(chain.network)).toEqual([])
        expect((await guest(`/campaigns/${campaignId}`)).data.status).toBe('active')
        expect((await guest(base)).data.next).toBe('fund')
        expect((await guest(`${base}/review/prepare`, { action: 'community' })).status).toBe(401)
        expect((await guest(`${base}/manage/prepare`, { action: 'reference' })).status).toBe(403)
      }
      return receipt.txHash
    }

    expect((await vault.status()).next).toBe('reference')
    const library = await execute('reference')
    const fundingHash = await execute('fund')
    expect(store.db.query('SELECT COUNT(*) AS total FROM donor_badges').get()).toEqual({ total: 0 })
    expect(await vault.status()).toMatchObject({ next: 'organizer', balance: 10 })
    if (campaignId) {
      const status = (await guest(base)).data
      const deposit = confirmed.get(fundingHash)?.find(utxo => utxo.output.address === status.address)
      expect(deposit?.output.amount).toEqual([{ unit: 'lovelace', quantity: '10000000' }])
      expect(status.balance).toBe(10)
      expect((await guest(`/campaigns/${campaignId}`)).data).toMatchObject({ goal: 500, status: 'active' })
      expect(store.db.query('SELECT goal_cents FROM created_campaigns WHERE id=?').get(campaignId))
        .toEqual({ goal_cents: 50000 })
    }

    await expect(prepare('release', organizer)).rejects.toThrow('O cofre mudou')
    await execute('organizer')
    expect(await vault.status()).toMatchObject({ next: 'community', balance: 10 })
    await expect(prepare('community', organizer)).rejects.toThrow('representante da comunidade')
    const communityDraft = await prepare('community', community)
    const forged = await wallets[0].signTx(communityDraft.unsignedTx, true, false)
    await expect(vault.submit({ id: communityDraft.id, witnesses: forged })).rejects.toThrow('A assinatura não corresponde')
    await execute('community', 1)
    await execute('release')
    expect(store.db.query('SELECT campaign,supporter FROM donor_badges').get()).toEqual({
      campaign: campaignId ?? 'aurora-biblioteca', supporter: walletIdentity(organizer).signer,
    })
    expect(await vault.status()).toMatchObject({ next: null, balance: 0, pending: null })
    expect(store.events()[0].txHash).toBeNull()
  } finally {
    clock.mockRestore()
    store.db.close()
  }
})
