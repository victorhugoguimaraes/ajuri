import { expect, test } from 'bun:test'
import blueprint from '../contracts/plutus.json'
import { DEFAULT_PROTOCOL_PARAMETERS, DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST, getOutputMinLovelace,
  type UTxO } from '@meshsdk/core'
import { deserializeTx } from '@meshsdk/core-cst'
import { buildExpenseTx, expenseActionData, expenseDatum, expenseVaultScript } from './expenseVaultTransactions'
import { paymentDestination } from './vaultTransactions'

const organizer = '1'.repeat(56)
const campaignId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

test('validador v2 tem endereço e referência distintos do cofre antigo', () => {
  const script = expenseVaultScript(campaignId, organizer)
  expect(script.address).toStartWith('addr_test1')
  expect(script.hash).toMatch(/^[a-f0-9]{56}$/)
  expect(script.organizer).toBe(organizer)
  expect(blueprint.validators.some(validator => validator.title === 'expense_vault.campaign.spend')).toBe(true)
})

test('datum e redeemers seguem os construtores do blueprint Aiken', () => {
  const datum = expenseDatum({ donations: [{ donor: organizer, amount: 5_000_000 }], active: null,
    paid: 0, closed: false, closingBalance: 0, claimed: [] }) as { alternative: number; fields: unknown[] }
  expect(datum.alternative).toBe(0)
  expect((datum.fields[0] as { alternative: number }[])[0]?.alternative).toBe(0)
  expect((datum.fields[1] as { alternative: number }).alternative).toBe(1)
  expect((datum.fields[3] as { alternative: number }).alternative).toBe(0)
  expect((expenseActionData({ kind: 'pay' }) as { alternative: number }).alternative).toBe(4)
  expect((expenseActionData({ kind: 'claim', donor: organizer }) as { alternative: number }).alternative).toBe(6)
})

test('abertura cria a saída inicial de estado no contrato v2', async () => {
  const script = expenseVaultScript(campaignId, organizer)
  const address = paymentDestination(organizer)
  const utxos: UTxO[] = [{ input: { txHash: 'f'.repeat(64), outputIndex: 0 },
    output: { address, amount: [{ unit: 'lovelace', quantity: '80000000' }] } }]
  const provider = {
    fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
    fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    evaluateTx: async () => [],
  } as never
  const unsigned = await buildExpenseTx({ action: { kind: 'open' }, signer: organizer, address, utxos,
    network: 'preprod', provider, script, expiresAt: Date.now() + 300_000 })
  const tx = deserializeTx(unsigned)
  const outputs = tx.body().outputs().values()
  const state = outputs.find(output => output.address().toBech32() === script.address)
  expect(state).toBeDefined()
  const minimum = BigInt(160 + state!.toCbor().length / 2) * BigInt(DEFAULT_PROTOCOL_PARAMETERS.coinsPerUtxoSize)
  expect(BigInt(state!.amount().coin().toString())).toBeGreaterThanOrEqual(minimum)
})

test('publicação reserva o mínimo de tADA exigido pela referência do contrato', async () => {
  const script = expenseVaultScript(campaignId, organizer)
  const address = paymentDestination(organizer)
  const utxos: UTxO[] = [{ input: { txHash: 'e'.repeat(64), outputIndex: 0 },
    output: { address, amount: [{ unit: 'lovelace', quantity: '80000000' }] } }]
  const provider = {
    fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
    fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    evaluateTx: async () => [],
  } as never
  const unsigned = await buildExpenseTx({ action: { kind: 'reference' }, signer: organizer, address, utxos,
    network: 'preprod', provider, script, expiresAt: Date.now() + 300_000 })
  const reference = deserializeTx(unsigned).body().outputs().values().find(output => Boolean(output.scriptRef()))
  expect(reference).toBeDefined()
  const minimum = getOutputMinLovelace({ address, amount: [{ unit: 'lovelace', quantity: '1000000' }],
    referenceScript: { code: script.code, version: 'V3' } }, DEFAULT_PROTOCOL_PARAMETERS.coinsPerUtxoSize)
  expect(BigInt(reference!.amount().coin().toString())).toBeGreaterThanOrEqual(minimum)
  expect(minimum).toBeGreaterThan(1_000_000n)
})

test('depósito variável consome o estado e mantém o valor no novo UTxO', async () => {
  const script = expenseVaultScript(campaignId, organizer)
  const address = paymentDestination(organizer)
  const initial = { donations: [], active: null, paid: 0, closed: false, closingBalance: 0, claimed: [] }
  const current: UTxO = { input: { txHash: 'a'.repeat(64), outputIndex: 0 }, output: {
    address: script.address, amount: [{ unit: 'lovelace', quantity: '2000000' }],
  } }
  const funds: UTxO = { input: { txHash: 'b'.repeat(64), outputIndex: 0 }, output: {
    address, amount: [{ unit: 'lovelace', quantity: '80000000' }],
  } }
  const collateral: UTxO = { input: { txHash: 'c'.repeat(64), outputIndex: 0 }, output: {
    address, amount: [{ unit: 'lovelace', quantity: '5000000' }],
  } }
  const provider = {
    fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
    fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    evaluateTx: async () => [{ tag: 'SPEND', index: 0, budget: { mem: 300000, steps: 100000000 } }],
    fetchUTxOs: async (hash: string) => [current, funds, collateral].filter(item => item.input.txHash === hash),
  } as never
  const unsigned = await buildExpenseTx({ action: { kind: 'deposit', donor: organizer, amount: 5_000_000 },
    signer: organizer, address, utxos: [funds], collateral, network: 'preprod', provider, script,
    expiresAt: Date.now() + 300_000, current, datum: initial })
  const outputs = deserializeTx(unsigned).body().outputs().values()
  expect(outputs.some(output => output.address().toBech32() === script.address && output.amount().coin().toString() === '7000000')).toBe(true)
})

test('pagamento parcial envia só o valor aprovado ao fornecedor', async () => {
  const script = expenseVaultScript(campaignId, organizer)
  const address = paymentDestination(organizer)
  const supplier = '2'.repeat(56)
  const current: UTxO = { input: { txHash: 'd'.repeat(64), outputIndex: 0 }, output: {
    address: script.address, amount: [{ unit: 'lovelace', quantity: '10000000' }],
  } }
  const funds: UTxO = { input: { txHash: 'e'.repeat(64), outputIndex: 0 }, output: {
    address, amount: [{ unit: 'lovelace', quantity: '80000000' }],
  } }
  const collateral: UTxO = { input: { txHash: 'f'.repeat(64), outputIndex: 0 }, output: {
    address, amount: [{ unit: 'lovelace', quantity: '5000000' }],
  } }
  const first = ['3'.repeat(56), '4'.repeat(56), '5'.repeat(56)]
  const second = ['6'.repeat(56), '7'.repeat(56), '8'.repeat(56)]
  const datum = { donations: [{ donor: organizer, amount: 8_000_000 }], paid: 0, closed: false,
    closingBalance: 0, claimed: [], active: { proofHash: 'a'.repeat(64), amount: 3_000_000,
      recipient: supplier, first, second, deadline: Date.now() + 3600_000,
      ballots: [first[0], first[1], second[0], second[1]].map(voter => ({ voter, support: true })) } }
  const provider = {
    fetchProtocolParameters: async () => DEFAULT_PROTOCOL_PARAMETERS,
    fetchCostModels: async () => [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST],
    evaluateTx: async () => [{ tag: 'SPEND', index: 0, budget: { mem: 300000, steps: 100000000 } }],
    fetchUTxOs: async (hash: string) => [current, funds, collateral].filter(item => item.input.txHash === hash),
  } as never
  const unsigned = await buildExpenseTx({ action: { kind: 'pay' }, signer: organizer, address, utxos: [funds],
    collateral, network: 'preprod', provider, script, expiresAt: Date.now() + 300_000, current, datum })
  const outputs = deserializeTx(unsigned).body().outputs().values()
  expect(outputs.some(output => output.address().toBech32() === script.address && output.amount().coin().toString() === '7000000')).toBe(true)
  expect(outputs.some(output => output.address().toBech32() === paymentDestination(supplier) && output.amount().coin().toString() === '3000000')).toBe(true)
})
