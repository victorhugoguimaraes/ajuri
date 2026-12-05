import { createHash } from 'node:crypto'

export type ExpenseCandidate = {
  account: string
  wallet: string
  donated: number
  history: boolean
  active: boolean
}

export type ExpensePanels = { first: string[]; second: string[] }

export function selectReplacement(candidates: readonly ExpenseCandidate[], blockHash: string, expenseId: string,
  original: ExpensePanels, current: ExpensePanels, old: string): string {
  const firstGroup = current.first.includes(old)
  if (!firstGroup && !current.second.includes(old)) throw new Error('Participante não está no sorteio')
  const excluded = new Set([...original.first, ...original.second, ...current.first, ...current.second])
  const pool = candidates.filter(person => person.active && person.donated > 0 && !excluded.has(person.wallet)
    && (!firstGroup || person.history))
  const ranked = pool.sort((a, b) => {
    const score = (wallet: string) => createHash('sha256').update(`ajuri-replace-v1\0${blockHash}\0${expenseId}\0${old}\0${wallet}`).digest('hex')
    return score(a.wallet).localeCompare(score(b.wallet)) || a.wallet.localeCompare(b.wallet)
  })
  if (!ranked.length) throw new Error('Não há mais participantes elegíveis para reposição')
  return ranked[0].wallet
}

/** The snapshot and the later block hash must both be published to reproduce this draw. */
export function selectPanels(candidates: readonly ExpenseCandidate[], blockHash: string, expenseId: string): ExpensePanels {
  if (!/^[a-f0-9]{64}$/i.test(blockHash) || !expenseId) throw new Error('Semente do sorteio inválida')
  const active = candidates.filter(person => person.active && person.donated > 0)
  if (new Set(active.map(person => person.wallet)).size !== active.length) throw new Error('Carteira duplicada na lista de participantes')

  const score = (wallet: string) => createHash('sha256')
    .update(`ajuri-expense-v1\0${blockHash.toLowerCase()}\0${expenseId}\0${wallet}`)
    .digest('hex')
  const drawn = (people: readonly ExpenseCandidate[]) => [...people]
    .sort((left, right) => score(left.wallet).localeCompare(score(right.wallet)) || left.wallet.localeCompare(right.wallet))

  const top = [...active].sort((left, right) => right.donated - left.donated || left.wallet.localeCompare(right.wallet))[0]
  const donors = active.filter(person => person.history || person.wallet === top?.wallet)
  const firstSize = Math.min(5, donors.length, active.length - 3)
  if (!top || firstSize < 3) {
    throw new Error('Não há participantes suficientes para os dois grupos')
  }
  const first = [top, ...drawn(donors.filter(person => person.wallet !== top.wallet)).slice(0, firstSize - 1)]
  const selected = new Set(first.map(person => person.wallet))
  const second = drawn(active.filter(person => !selected.has(person.wallet))).slice(0, 5)
  if (second.length < 3) throw new Error('Não há participantes suficientes para os dois grupos')
  return { first: first.map(person => person.wallet), second: second.map(person => person.wallet) }
}
