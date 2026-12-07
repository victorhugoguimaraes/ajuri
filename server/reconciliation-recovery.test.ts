import { expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, MeshWallet, resolveTxHash, type UTxO } from '@meshsdk/core'
import { deserializeTx, toTxUnspentOutput } from '@meshsdk/core-cst'
import { createApi } from './app'
import { Blockchain } from './blockchain'
import { reconcileCampaignVaultsOnce } from './reconcileCampaignVaults'
import { ApiError, Store } from './store'
import { CampaignVault, walletIdentity } from './vault'

const origin = 'http://localhost:5173'

function startApiWithManualTick(store: Store, chain: Blockchain) {
  let tick: (() => Promise<void>) | undefined
  const captureInterval = (callback: () => Promise<void>) => {
    tick = callback
    return { unref() {} }
  }
  // Only the production scheduler's callback and unref() are used at this test boundary.
  const interval = spyOn(globalThis, 'setInterval').mockImplementation(captureInterval as unknown as typeof setInterval)
  try {
    const api = createApi(store, chain, 'senha-ficticia', origin, undefined, undefined, undefined, true)
    if (!tick) throw new Error('A API não agendou a reconciliação de campanhas.')
    return { api, tick }
  } finally {
    interval.mockRestore()
  }
}

test('retoma a ativação após reiniciar e mantém o hash ao recuperar uma falha transitória', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ajuri-recovery-'))
  const path = join(folder, 'test.sqlite')
  const campaignId = crypto.randomUUID()
  const submitted: string[] = []
  const checked: string[] = []
  const fetched: string[] = []
  let confirmedOutputs: UTxO[] = []
  let providerUnavailable = true
  let store: Store | undefined

  try {
    const [organizer, community] = await Promise.all([0, 1].map(async () => {
      const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
      await wallet.init()
      return wallet
    }))
    const organizerAddress = await organizer.getChangeAddress()
    const communityAddress = await community.getChangeAddress()
    const funding: UTxO = {
      input: { txHash: '1'.repeat(64), outputIndex: 0 },
      output: { address: organizerAddress, amount: [{ unit: 'lovelace', quantity: '80000000' }] },
    }

    store = new Store(path)
    const initialChain = new Blockchain(store, '', 'preview')
    initialChain.provider = {
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      fetchUTxOs: async (hash: string) => hash === funding.input.txHash ? [funding] : [],
      evaluateTx: async () => [],
      submitTx: async (signed: string) => {
        const hash = resolveTxHash(signed)
        submitted.push(hash)
        confirmedOutputs = deserializeTx(signed).body().outputs().flatMap((output, outputIndex) => {
          const script = output.scriptRef()
          return script ? [{
            input: { txHash: hash, outputIndex },
            output: {
              address: output.address().toBech32(),
              amount: [{ unit: 'lovelace', quantity: output.amount().coin().toString() }],
              scriptRef: script.toCbor().toString(),
              scriptHash: script.hash().toString(),
            },
          }] : []
        })
        return hash
      },
    } as never
    store.createCampaign({ id: campaignId, title: 'Horta QA', place: 'Bairro QA', category: 'Outros', description: 'Campanha fictícia', goal: 500 }, null)
    store.db.run('UPDATE created_campaigns SET vault_version=1 WHERE id=?', [campaignId])
    store.configureCampaignVault(campaignId, null, organizerAddress, communityAddress, initialChain.network)
    const vault = new CampaignVault(store, initialChain, organizerAddress, communityAddress, campaignId)
    const draft = await vault.prepare({ action: 'reference', address: organizerAddress, utxos: [toTxUnspentOutput(funding).toCbor()], collateral: [] })
    const expectedHash = resolveTxHash(draft.unsignedTx)
    const witnesses = await organizer.signTx(draft.unsignedTx, false, false)
    const receipt = await vault.submit({ id: draft.id, witnesses }, { signer: walletIdentity(organizerAddress).signer, area: 'management' })
    expect(receipt).toEqual({ action: 'reference', txHash: expectedHash })
    expect(confirmedOutputs).toHaveLength(1)
    store.db.close()
    store = undefined

    store = new Store(path)
    const restartedChain = new Blockchain(store, '', 'preview')
    restartedChain.transactionStatus = async hash => {
      checked.push(hash)
      if (providerUnavailable) throw new ApiError(502, 'Provedor indisponível na fixture.')
      return hash === expectedHash ? 'confirmed' : 'missing'
    }
    restartedChain.provider = {
      fetchUTxOs: async (hash: string) => {
        fetched.push(hash)
        return hash === expectedHash ? confirmedOutputs : []
      },
      submitTx: async (signed: string) => {
        const hash = resolveTxHash(signed)
        submitted.push(hash)
        return hash
      },
    } as never
    const { api, tick } = startApiWithManualTick(store, restartedChain)
    const get = async (route: string) => {
      const response = await api(new Request(`${origin}/api${route}`))
      expect(response.status).toBe(200)
      return response.json()
    }

    expect(await get('/campaigns')).toEqual([])
    expect(checked).toEqual([])
    await tick()
    expect(await get('/campaigns')).toEqual([])
    expect(store.pendingCampaignActivations('preview')).toEqual([{ id: campaignId }])
    expect(checked).toEqual([expectedHash])
    expect(fetched).toEqual([])

    providerUnavailable = false
    await tick()
    const catalog = await get('/campaigns')
    expect(catalog).toHaveLength(1)
    expect(catalog).toMatchObject([{ id: campaignId, status: 'active' }])
    expect(store.pendingCampaignActivations('preview')).toEqual([])
    expect(await reconcileCampaignVaultsOnce({
      store,
      chain: restartedChain,
      getCampaignVault: () => { throw new Error('Campanha recuperada não deve ser consultada novamente.') },
    })).toMatchObject({ outcome: 'idle', pendingCount: 0 })
    expect(await get('/campaigns')).toEqual(catalog)
    expect(checked).toEqual([expectedHash, expectedHash])
    expect(fetched).toEqual([expectedHash])
    expect(submitted).toEqual([expectedHash])

    const status = await get(`/vault/campaigns/${campaignId}`)
    expect(status).toMatchObject({ receipts: [receipt], pending: null, next: 'fund' })
    expect(checked).toEqual([expectedHash, expectedHash])
  } finally {
    store?.db.close()
    rmSync(folder, { recursive: true, force: true })
  }
})
