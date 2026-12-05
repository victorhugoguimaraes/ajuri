import { MeshTxBuilder, applyParamsToScript, getOutputMinLovelace, mConStr, resolvePlutusScriptAddress, resolvePlutusScriptHash, resolveSlotNo,
  type BlockfrostProvider, type UTxO } from '@meshsdk/core'
import blueprint from '../contracts/plutus.json'
import type { TestNetwork } from '../src/domain/api'
import { ApiError } from './store'
import { paymentDestination } from './vaultTransactions'
import { advanceExpenseVault, STATE_FLOOR } from './expenseVaultState'

type Donation = { donor: string; amount: number }
type Ballot = { voter: string; support: boolean }
export type ExpenseProposal = {
  proofHash: string
  amount: number
  recipient: string
  first: string[]
  second: string[]
  ballots: Ballot[]
  deadline: number
}
export type ExpenseVaultDatum = {
  donations: Donation[]
  active: ExpenseProposal | null
  paid: number
  closed: boolean
  closingBalance: number
  claimed: string[]
}
export type ExpenseAction =
  | { kind: 'deposit'; donor: string; amount: number }
  | { kind: 'propose'; expense: ExpenseProposal }
  | { kind: 'vote'; voter: string; support: boolean }
  | { kind: 'replace'; old: string; replacement: string; newDeadline: number }
  | { kind: 'pay' }
  | { kind: 'close' }
  | { kind: 'claim'; donor: string }
  | { kind: 'reject' }

export function expenseVaultScript(campaignId: string, organizer: string) {
  const id = campaignId.replaceAll('-', '')
  if (!/^[a-f0-9]{32}$/i.test(id) || !/^[a-f0-9]{56}$/i.test(organizer)) throw new Error('Parâmetros inválidos do cofre de despesas')
  const validator = blueprint.validators.find(item => item.title === 'expense_vault.campaign.spend')
  if (!validator) throw new Error('Contrato de despesas ausente no blueprint')
  const code = applyParamsToScript(validator.compiledCode, [id, organizer], 'Mesh')
  const address = resolvePlutusScriptAddress({ code, version: 'V3' }, 0)
  return { code, address, hash: resolvePlutusScriptHash(address), organizer }
}

function expenseData(expense: ExpenseProposal) {
  return mConStr(0, [expense.proofHash, expense.amount, expense.recipient,
    expense.first, expense.second,
    expense.ballots.map(ballot => mConStr(0, [ballot.voter, mConStr(ballot.support ? 1 : 0, [])])),
    expense.deadline])
}

export function expenseDatum(datum: ExpenseVaultDatum) {
  return mConStr(0, [
    datum.donations.map(donation => mConStr(0, [donation.donor, donation.amount])),
    datum.active ? mConStr(0, [expenseData(datum.active)]) : mConStr(1, []),
    datum.paid,
    mConStr(datum.closed ? 1 : 0, []),
    datum.closingBalance,
    datum.claimed,
  ])
}

export function expenseActionData(action: ExpenseAction) {
  switch (action.kind) {
    case 'deposit': return mConStr(0, [action.donor, action.amount])
    case 'propose': return mConStr(1, [expenseData(action.expense)])
    case 'vote': return mConStr(2, [action.voter, mConStr(action.support ? 1 : 0, [])])
    case 'replace': return mConStr(3, [action.old, action.replacement, action.newDeadline])
    case 'pay': return mConStr(4, [])
    case 'close': return mConStr(5, [])
    case 'claim': return mConStr(6, [action.donor])
    case 'reject': return mConStr(7, [])
  }
}

export type ExpenseTxAction = ExpenseAction | { kind: 'reference' } | { kind: 'open' }

export async function buildExpenseTx(input: {
  action: ExpenseTxAction
  signer: string
  address: string
  utxos: UTxO[]
  collateral?: UTxO
  network: TestNetwork
  provider: BlockfrostProvider
  script: ReturnType<typeof expenseVaultScript>
  expiresAt: number
  current?: UTxO
  datum?: ExpenseVaultDatum
  reference?: UTxO
}) {
  const { action, signer, address, utxos, collateral, network, provider, script, expiresAt, current, datum, reference } = input
  const builder = new MeshTxBuilder({ fetcher: provider, evaluator: provider })
  const protocol = await provider.fetchProtocolParameters()
  builder.protocolParams(protocol).setNetwork(network)
  builder.requiredSignerHash(signer).invalidHereafter(Number(resolveSlotNo(network, expiresAt))).changeAddress(address)
  if ((action.kind === 'replace' || action.kind === 'reject') && datum?.active) {
    builder.invalidBefore(Number(resolveSlotNo(network, datum.active.deadline)) + 2)
  }
  const spendable = collateral
    ? utxos.filter(item => item.input.txHash !== collateral.input.txHash || item.input.outputIndex !== collateral.input.outputIndex)
    : utxos

  if (action.kind === 'reference') {
    const referenceOutput = { address, amount: [{ unit: 'lovelace', quantity: '1000000' }],
      referenceScript: { code: script.code, version: 'V3' as const } }
    const minimum = getOutputMinLovelace(referenceOutput, protocol.coinsPerUtxoSize)
    builder.txOut(address, [{ unit: 'lovelace', quantity: minimum.toString() }]).txOutReferenceScript(script.code, 'V3')
  } else if (action.kind === 'open') {
    const initial: ExpenseVaultDatum = { donations: [], active: null, paid: 0, closed: false, closingBalance: 0, claimed: [] }
    builder.txOut(script.address, [{ unit: 'lovelace', quantity: String(STATE_FLOOR) }]).txOutInlineDatumValue(expenseDatum(initial))
  } else {
    if (!current || !datum || current.output.address !== script.address) throw new ApiError(409, 'Atualize o cofre antes de continuar')
    if (!collateral) throw new ApiError(400, 'Reserve garantia na carteira para assinar esta etapa')
    const balance = Number(current.output.amount.find(item => item.unit === 'lovelace')?.quantity)
    if (!Number.isSafeInteger(balance)) throw new ApiError(409, 'Saldo inválido no cofre')
    const next = advanceExpenseVault(datum, action, balance)
    builder.spendingPlutusScriptV3()
      .txIn(current.input.txHash, current.input.outputIndex, current.output.amount, current.output.address)
      .txInInlineDatumPresent()
      .txInRedeemerValue(expenseActionData(action))
    if (reference?.output.scriptRef) {
      builder.spendingTxInReference(reference.input.txHash, reference.input.outputIndex, String(reference.output.scriptRef.length / 2), script.hash)
    } else {
      builder.txInScript(script.code)
    }
    builder.txInCollateral(collateral.input.txHash, collateral.input.outputIndex, collateral.output.amount, collateral.output.address)
    if (next.next) builder.txOut(script.address, [{ unit: 'lovelace', quantity: String(next.nextBalance) }]).txOutInlineDatumValue(expenseDatum(next.next))
    if (next.payment) builder.txOut(paymentDestination(next.payment.recipient), [{ unit: 'lovelace', quantity: String(next.payment.amount) }])
    if (next.stateRefund) builder.txOut(paymentDestination(script.organizer), [{ unit: 'lovelace', quantity: String(next.stateRefund) }])
  }
  if (!spendable.length) throw new ApiError(400, 'Sua carteira precisa de tADA para a taxa da operação')
  return builder.selectUtxosFrom(spendable).complete()
}
