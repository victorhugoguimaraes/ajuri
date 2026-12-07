import type { ExpenseAction, ExpenseVaultDatum } from './expenseVaultTransactions'

const REFUND_FLOOR = 2_000_000
export const STATE_FLOOR = 2_000_000

type Transition = {
  next: ExpenseVaultDatum | null
  nextBalance: number
  payment?: { recipient: string; amount: number }
  stateRefund?: number
}

function fail(message: string): never { throw new Error(message) }
function keys(datum: ExpenseVaultDatum) { return [...new Set(datum.donations.map(item => item.donor))] }
function total(datum: ExpenseVaultDatum, donor?: string) {
  return datum.donations.reduce((sum, item) => sum + (donor === undefined || item.donor === donor ? item.amount : 0), 0)
}
function quorum(panel: string[], datum: ExpenseVaultDatum) {
  const yes = datum.active?.ballots.filter(ballot => ballot.support && panel.includes(ballot.voter)).length ?? 0
  return panel.length >= 3 && panel.length <= 5 && yes > panel.length / 2
}
function panelValid(first: string[], second: string[]) {
  const all = [...first, ...second]
  return first.length >= 3 && first.length <= 5 && second.length >= 3 && second.length <= 5 && new Set(all).size === all.length
}

export function advanceExpenseVault(datum: ExpenseVaultDatum, action: ExpenseAction, balance: number): Transition {
  if (!Number.isSafeInteger(balance) || balance < STATE_FLOOR) fail('Saldo do cofre inválido')
  const donors = keys(datum)
  const active = datum.active
  if (action.kind !== 'claim' && datum.closed) fail('A campanha já foi encerrada')

  switch (action.kind) {
    case 'deposit': {
      if (!Number.isSafeInteger(action.amount) || action.amount < (donors.includes(action.donor) ? 1 : REFUND_FLOOR)) fail('Depósito abaixo do mínimo')
      return { next: { ...datum, donations: [{ donor: action.donor, amount: action.amount }, ...datum.donations] }, nextBalance: balance + action.amount }
    }
    case 'propose': {
      if (active) fail('Já existe uma despesa em votação')
      const expense = action.expense
      if (!panelValid(expense.first, expense.second) || expense.ballots.length) fail('Grupos de votação inválidos')
      if (!Number.isSafeInteger(expense.amount) || balance - expense.amount < donors.length * REFUND_FLOOR + STATE_FLOOR) fail('A despesa ultrapassa a reserva do cofre')
      return { next: { ...datum, active: { ...expense } }, nextBalance: balance }
    }
    case 'vote': {
      if (!active) fail('Não há despesa em votação')
      if (![...active.first, ...active.second].includes(action.voter)) fail('Carteira não sorteada')
      if (active.ballots.some(ballot => ballot.voter === action.voter)) fail('Esta carteira já votou')
      return { next: { ...datum, active: { ...active, ballots: [{ voter: action.voter, support: action.support }, ...active.ballots] } }, nextBalance: balance }
    }
    case 'replace': {
      if (!active) fail('Não há despesa em votação')
      if (![...active.first, ...active.second].includes(action.old) || active.ballots.some(ballot => ballot.voter === action.old)) fail('Só alguém ausente pode ser substituído')
      if ([...active.first, ...active.second].includes(action.replacement)) fail('Pessoa já está em um grupo')
      if (action.newDeadline <= active.deadline) fail('Novo prazo inválido')
      const first = active.first.map(wallet => wallet === action.old ? action.replacement : wallet)
      const second = active.second.map(wallet => wallet === action.old ? action.replacement : wallet)
      return { next: { ...datum, active: { ...active, first, second, deadline: action.newDeadline } }, nextBalance: balance }
    }
    case 'pay': {
      if (!active) fail('Não há despesa aprovada')
      if (!quorum(active.first, datum) || !quorum(active.second, datum)) fail('Faltam as duas maiorias')
      if (balance - active.amount < donors.length * REFUND_FLOOR + STATE_FLOOR) fail('A despesa ultrapassa a reserva do cofre')
      return { next: { ...datum, active: null, paid: datum.paid + active.amount }, nextBalance: balance - active.amount,
        payment: { recipient: active.recipient, amount: active.amount } }
    }
    case 'close': {
      if (active) fail('Conclua a votação antes de encerrar')
      if (!donors.length || balance < donors.length * REFUND_FLOOR + STATE_FLOOR) fail('Reserva de devolução insuficiente')
      return { next: { ...datum, closed: true, closingBalance: balance }, nextBalance: balance }
    }
    case 'claim': {
      if (!datum.closed || !donors.includes(action.donor) || datum.claimed.includes(action.donor)) fail('Devolução indisponível')
      const remaining = donors.length - datum.claimed.length
      const last = remaining === 1
      const excess = datum.closingBalance - STATE_FLOOR - donors.length * REFUND_FLOOR
      const contributedAboveFloor = total(datum) - donors.length * REFUND_FLOOR
      const weight = total(datum, action.donor) - REFUND_FLOOR
      const share = last ? balance - STATE_FLOOR : REFUND_FLOOR + (contributedAboveFloor > 0
        ? Number(BigInt(excess) * BigInt(weight) / BigInt(contributedAboveFloor))
        : Math.floor(excess / donors.length))
      if (share < REFUND_FLOOR) fail('Devolução abaixo do mínimo')
      if (last) return { next: null, nextBalance: 0, payment: { recipient: action.donor, amount: share }, stateRefund: STATE_FLOOR }
      if (balance - share < (remaining - 1) * REFUND_FLOOR + STATE_FLOOR) fail('Reserva de devolução insuficiente')
      return { next: { ...datum, claimed: [action.donor, ...datum.claimed] }, nextBalance: balance - share,
        payment: { recipient: action.donor, amount: share } }
    }
    case 'reject': {
      if (!active) fail('Não há despesa em votação')
      if (Date.now() <= active.deadline) fail('Aguarde o fim do prazo da votação')
      const possible = (panel: string[]) => active.ballots.filter(ballot => ballot.support && panel.includes(ballot.voter)).length
        + panel.filter(voter => !active.ballots.some(ballot => ballot.voter === voter)).length > panel.length / 2
      if (possible(active.first) && possible(active.second)) fail('Substitua quem não votou antes de encerrar a despesa')
      return { next: { ...datum, active: null }, nextBalance: balance }
    }
  }
}
