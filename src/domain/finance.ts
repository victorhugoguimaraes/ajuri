import type { CampaignLedger } from './models'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const money = (value: number) => brl.format(value)

export function summarizeLedger({ contributions, expenses, goal }: CampaignLedger) {
  const totals = { confirmed: 0, pending: 0, disputed: 0 }
  for (const { status, amount } of contributions) {
    totals[status] += amount
  }
  return {
    confirmed: totals.confirmed,
    pending: totals.pending,
    disputed: totals.disputed,
    balance: totals.confirmed - expenses,
    progress: Math.min(100, Math.round((totals.confirmed / goal) * 100)),
  }
}
