import { expect, test } from 'bun:test'
import { Blockchain } from './blockchain'
import { Store } from './store'
import { ExpenseVault } from './expenseVault'
import { expenseVaultScript } from './expenseVaultTransactions'
import { paymentDestination } from './vaultTransactions'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, type UTxO } from '@meshsdk/core'
import { deserializeTx, toTxUnspentOutput } from '@meshsdk/core-cst'

const campaignId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const organizer = '1'.repeat(56)

test('envio pendente usa a mesma transação e recusa outra carteira', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const script = expenseVaultScript(campaignId, organizer)
    const sent: string[] = []
    chain.provider = { submitTx: async (body: string) => { sent.push(body); return 'a'.repeat(64) } } as never
    chain.transactionStatus = async () => 'missing'
    store.set(`expense-vault-v1-preprod-${campaignId}`, JSON.stringify({ receipts: [], pending: {
      id: 'draft-1', action: { kind: 'deposit', donor: organizer, amount: 5_000_000 }, signer: organizer,
      txHash: 'a'.repeat(64), signedTx: '00', expiresAt: Date.now() + 60_000,
    }, scriptHash: script.hash }))
    const vault = new ExpenseVault(store, chain, campaignId, paymentDestination(organizer))
    expect((await vault.status()).pending?.id).toBe('draft-1')
    await expect(vault.submit({ id: 'draft-1' }, '2'.repeat(56))).rejects.toThrow('carteira')
    expect(sent).toHaveLength(0)
    await expect(vault.submit({ id: 'draft-1' }, organizer)).resolves.toMatchObject({ txHash: 'a'.repeat(64) })
    expect(sent).toEqual(['00'])
  } finally { store.db.close() }
})

test('recusa definitiva da Cardano libera o rascunho e explica o erro', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    chain.provider = { submitTx: async () => { throw JSON.stringify({ data: { status_code: 400,
      message: 'BabbageOutputTooSmallUTxO' } }) } } as never
    chain.transactionStatus = async () => 'missing'
    const key = `expense-vault-v1-preprod-${campaignId}`
    store.set(key, JSON.stringify({ receipts: [], pending: { id: 'reference-1', action: { kind: 'reference' },
      signer: organizer, txHash: 'a'.repeat(64), signedTx: '00', expiresAt: Date.now() + 60_000 } }))
    const vault = new ExpenseVault(store, chain, campaignId, paymentDestination(organizer))
    await expect(vault.submit({ id: 'reference-1' }, organizer)).rejects.toThrow('precisa de mais tADA')
    const progress = JSON.parse(store.get(key)!)
    expect(progress.pending).toBeUndefined()
    expect(progress.notice).toContain('precisa de mais tADA')
  } finally { store.db.close() }
})

test('só confirma abertura se o saldo e o datum da Cardano corresponderem ao preparado', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const script = expenseVaultScript(campaignId, organizer)
    const nextDatum = { donations: [], active: null, paid: 0, closed: false, closingBalance: 0, claimed: [] }
    store.set(`expense-vault-v1-preprod-${campaignId}`, JSON.stringify({ receipts: [], pending: {
      id: 'open-1', action: { kind: 'open' }, signer: organizer, txHash: 'b'.repeat(64),
      signedTx: '00', expiresAt: Date.now() + 60_000, nextDatum, expectedBalance: 2_000_000,
    } }))
    chain.transactionStatus = async () => 'confirmed'
    const output = { input: { txHash: 'b'.repeat(64), outputIndex: 0 },
      output: { address: script.address, amount: [{ unit: 'lovelace', quantity: '3000000' }],
        plutusData: 'd8799f80d87a8000d879800080ff' } }
    chain.provider = { fetchUTxOs: async () => [output], fetchAddressUTxOs: async () => [output] } as never
    const vault = new ExpenseVault(store, chain, campaignId, paymentDestination(organizer))
    await expect(vault.status()).rejects.toThrow('Novo saldo')
    expect((store.get(`expense-vault-v1-preprod-${campaignId}`) ?? '')).toContain('open-1')
    output.output.amount[0]!.quantity = '2000000'
    output.output.plutusData = 'd8799f80d87a8001d879800080ff'
    await expect(vault.status()).rejects.toThrow('Novo saldo')
    output.output.plutusData = 'd8799f80d87a8000d879800080ff'
    expect(await vault.status()).toMatchObject({ opened: true, balance: 2_000_000, pending: null })
  } finally { store.db.close() }
})

test('prepara publicação com UTxO de outro endereço informado pela extensão', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const changeAddress = paymentDestination(organizer)
    const receiveAddress = paymentDestination('2'.repeat(56))
    const funding: UTxO = { input: { txHash: 'c'.repeat(64), outputIndex: 0 }, output: {
      address: receiveAddress, amount: [{ unit: 'lovelace', quantity: '80000000' }],
    } }
    chain.provider = {
      fetchUTxOs: async (hash: string) => hash === funding.input.txHash ? [funding] : [],
      fetchAddressUTxOs: async (address: string) => address === funding.output.address ? [funding] : [],
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [],
    } as never
    const vault = new ExpenseVault(store, chain, campaignId, changeAddress)
    const draft = await vault.prepare({ action: { kind: 'reference' }, address: changeAddress,
      utxos: [toTxUnspentOutput(funding).toCbor()], collateral: [] })
    expect(draft.unsignedTx).toMatch(/^[a-f0-9]+$/)
  } finally { store.db.close() }
})

test('explica quando UTxOs da extensão não existem na rede configurada', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const address = paymentDestination(organizer)
    const funding: UTxO = { input: { txHash: 'd'.repeat(64), outputIndex: 0 }, output: {
      address, amount: [{ unit: 'lovelace', quantity: '80000000' }],
    } }
    chain.provider = { fetchUTxOs: async () => { throw JSON.stringify({ data: { status_code: 404 } }) } } as never
    const vault = new ExpenseVault(store, chain, campaignId, address)
    await expect(vault.prepare({ action: { kind: 'reference' }, address,
      utxos: [toTxUnspentOutput(funding).toCbor()], collateral: [] })).rejects.toThrow('não foram encontradas na Preprod')
  } finally { store.db.close() }
})

test('não prepara transação usando UTxO histórico já gasto', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const address = paymentDestination(organizer)
    const spent: UTxO = { input: { txHash: 'e'.repeat(64), outputIndex: 0 }, output: {
      address, amount: [{ unit: 'lovelace', quantity: '80000000' }],
    } }
    chain.provider = {
      fetchUTxOs: async () => [spent], // Histórico da transação, mesmo após o gasto.
      fetchAddressUTxOs: async () => [], // Estado atual da carteira na Cardano.
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [],
    } as never
    const vault = new ExpenseVault(store, chain, campaignId, address)
    await expect(vault.prepare({ action: { kind: 'reference' }, address,
      utxos: [toTxUnspentOutput(spent).toCbor()], collateral: [] })).rejects.toThrow(/gasto|disponível/i)
  } finally { store.db.close() }
})

test('abertura usa o troco confirmado quando a Lace ainda mostra a saída gasta na publicação', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preprod')
    const address = paymentDestination(organizer)
    const spent = { input: { txHash: 'd'.repeat(64), outputIndex: 0 }, output: {
      address, amount: [{ unit: 'lovelace', quantity: '80000000' }],
    } }
    const publishedHash = 'e'.repeat(64)
    const reference = { txHash: publishedHash, outputIndex: 0, address }
    const change = { input: { txHash: publishedHash, outputIndex: 1 }, output: spent.output }
    store.set(`expense-vault-v1-preprod-${campaignId}`, JSON.stringify({ receipts: [], reference }))
    chain.provider = {
      fetchUTxOs: async (hash: string) => hash === publishedHash ? [change] : [spent],
      fetchAddressUTxOs: async () => [{ input: reference, output: spent.output }, change],
      fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
      fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
      evaluateTx: async () => [],
    } as never
    const vault = new ExpenseVault(store, chain, campaignId, address)
    const draft = await vault.prepare({ action: { kind: 'open' }, address,
      utxos: [toTxUnspentOutput(spent).toCbor()], collateral: [] })
    const inputs = [...deserializeTx(draft.unsignedTx).body().inputs().values()]
    expect(inputs.map(input => [input.transactionId(), Number(input.index())])).toEqual([[publishedHash, 1]])
  } finally { store.db.close() }
})
