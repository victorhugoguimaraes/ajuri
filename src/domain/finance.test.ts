import { describe, expect, test } from 'bun:test'
import { summarizeLedger } from './finance'
import type { Contribution } from './models'

const contributions: Contribution[] = [
  { id: 1, label: 'A', amount: 100, status: 'confirmed', date: 'hoje' },
  { id: 2, label: 'B', amount: 50, status: 'pending', date: 'hoje' },
  { id: 3, label: 'C', amount: 25, status: 'disputed', date: 'hoje' },
]

describe('campaign ledger', () => {
  test('counts only confirmed contributions in progress and balance', () => {
    expect(summarizeLedger({ contributions, expenses: 40, goal: 500 })).toEqual({
      confirmed: 100, pending: 50, disputed: 25, balance: 60, progress: 20,
    })
  })

})
