import { expect, test } from 'bun:test'
import { selectPanels, selectReplacement } from './expenseSelection'

const candidates = [
  { account: 'a', wallet: '01', donated: 20_000_000, history: true, active: true },
  { account: 'b', wallet: '02', donated: 5_000_000, history: true, active: true },
  { account: 'c', wallet: '03', donated: 4_000_000, history: true, active: true },
  { account: 'd', wallet: '04', donated: 3_000_000, history: true, active: true },
  { account: 'e', wallet: '05', donated: 2_000_000, history: true, active: true },
  { account: 'f', wallet: '06', donated: 1_000_000, history: true, active: true },
  { account: 'g', wallet: '07', donated: 1_000_000, history: false, active: true },
  { account: 'h', wallet: '08', donated: 1_000_000, history: false, active: true },
]

test('sorteio reproduzível mantém o maior doador e grupos distintos', () => {
  const result = selectPanels(candidates, 'a'.repeat(64), 'expense-1')
  expect(result).toEqual(selectPanels([...candidates].reverse(), 'a'.repeat(64), 'expense-1'))
  expect(result.first).toHaveLength(5)
  expect(result.first).toContain('01')
  expect(result.second).toHaveLength(3)
  expect(new Set([...result.first, ...result.second]).size).toBe(8)
})

test('sem três pessoas elegíveis em cada grupo não abre votação', () => {
  expect(() => selectPanels(candidates.slice(0, 5), 'b'.repeat(64), 'expense-2')).toThrow('participantes')
})

test('seis doadores formam dois grupos de três e pessoas sem doação ficam fora', () => {
  const pool = candidates.map((candidate, index) => index < 6 ? candidate : { ...candidate, donated: 0 })
  const result = selectPanels(pool, 'f'.repeat(64), 'expense-6')
  expect(result.first).toHaveLength(3)
  expect(result.second).toHaveLength(3)
  expect([...result.first, ...result.second]).not.toContain('07')
  expect([...result.first, ...result.second]).not.toContain('08')
  expect(() => selectReplacement(pool, 'f'.repeat(64), 'expense-6', result, result, result.second[0]!)).toThrow('elegíveis')
})

test('contas sem doação ou histórico não entram no primeiro grupo', () => {
  const result = selectPanels(candidates, 'c'.repeat(64), 'expense-3')
  expect(result.first.every(wallet => candidates.find(c => c.wallet === wallet)?.donated)).toBe(true)
})

test('maior doador participa mesmo sem comentário anterior', () => {
  const changed = candidates.map(person => person.wallet === '01' ? { ...person, history: false } : person)
  const result = selectPanels(changed, 'd'.repeat(64), 'expense-4')
  expect(result.first).toContain('01')
})

test('substituição é reproduzível e não recircula os grupos originais', () => {
  const original = selectPanels(candidates, 'e'.repeat(64), 'expense-5')
  const extra = [{ account: 'i', wallet: '09', donated: 3_000_000, history: true, active: true },
    { account: 'j', wallet: '10', donated: 0, history: false, active: true }]
  const replacement = selectReplacement([...candidates, ...extra], 'e'.repeat(64), 'expense-5', original, original, original.first[1])
  expect(replacement).toBe('09')
  expect(selectReplacement([...extra, ...candidates], 'e'.repeat(64), 'expense-5', original, original, original.first[1])).toBe(replacement)
})
