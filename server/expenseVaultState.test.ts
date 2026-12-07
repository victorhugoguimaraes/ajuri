import { expect, test } from 'bun:test'
import { advanceExpenseVault } from './expenseVaultState'
import type { ExpenseVaultDatum } from './expenseVaultTransactions'

const donors = [{ donor: 'a'.repeat(56), amount: 8_000_000 }, { donor: 'b'.repeat(56), amount: 6_000_000 }]
const first = ['1', '2', '3'].map(value => value.repeat(56))
const second = ['4', '5', '6'].map(value => value.repeat(56))
const expense = {
  proofHash: 'c'.repeat(64), amount: 4_000_000, recipient: 'd'.repeat(56), first, second,
  ballots: [first[0], first[1], second[0], second[1]].map(voter => ({ voter, support: true })), deadline: 1_800_000_000_000,
}

test('pagamento parcial preserva saldo e reserva dos dois doadores', () => {
  const datum: ExpenseVaultDatum = { donations: donors, active: expense, paid: 0, closed: false, closingBalance: 0, claimed: [] }
  const result = advanceExpenseVault(datum, { kind: 'pay' }, 16_000_000)
  expect(result.next?.paid).toBe(4_000_000)
  expect(result.next?.active).toBeNull()
  expect(result.nextBalance).toBe(12_000_000)
  expect(result.payment).toEqual({ recipient: expense.recipient, amount: 4_000_000 })
  expect(() => advanceExpenseVault(datum, { kind: 'pay' }, 9_000_000)).toThrow('reserva')
})

test('sorteado vota uma vez e substituição preserva os votos', () => {
  const datum: ExpenseVaultDatum = { donations: donors, active: { ...expense, ballots: [] }, paid: 0, closed: false, closingBalance: 0, claimed: [] }
  const voted = advanceExpenseVault(datum, { kind: 'vote', voter: first[0], support: true }, 16_000_000).next!
  expect(voted.active?.ballots).toHaveLength(1)
  expect(() => advanceExpenseVault(voted, { kind: 'vote', voter: first[0], support: true }, 16_000_000)).toThrow('votou')
  const replaced = advanceExpenseVault(voted, { kind: 'replace', old: first[1], replacement: '7'.repeat(56), newDeadline: expense.deadline + 172_800_000 }, 16_000_000).next!
  expect(replaced.active?.ballots).toEqual(voted.active?.ballots)
  expect(replaced.active?.first).toContain('7'.repeat(56))
})

test('última devolução encerra o UTxO e devolve a base de estado à organização', () => {
  const datum: ExpenseVaultDatum = { donations: donors, active: null, paid: 4_000_000, closed: true, closingBalance: 12_000_000, claimed: ['a'.repeat(56)] }
  const result = advanceExpenseVault(datum, { kind: 'claim', donor: 'b'.repeat(56) }, 6_400_000)
  expect(result.next).toBeNull()
  expect(result.payment).toEqual({ recipient: 'b'.repeat(56), amount: 4_400_000 })
  expect(result.stateRefund).toBe(2_000_000)
})
