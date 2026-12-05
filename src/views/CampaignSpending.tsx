import { money } from '../domain/finance'
import { Icon } from '../ui/Icon'
import './campaignSpending.css'

type SpendingEntry = {
  description: string
  detail?: string
  amount: number
}

type PlannedEntry = Omit<SpendingEntry, 'amount'> & { amount?: number; status?: string }

type CampaignSpendingProps = {
  id: string
  raised: number
  paid: SpendingEntry[]
  planned: PlannedEntry[]
  note: string
  balanceLabel?: string
}

export function CampaignSpending({ id, raised, paid, planned, note, balanceLabel = 'Saldo atual' }: CampaignSpendingProps) {
  const receivedCents = Math.round(raised * 100)
  const spentCents = paid.reduce((sum, item) => sum + Math.round(item.amount * 100), 0)
  const balance = (receivedCents - spentCents) / 100
  const spentShare = Math.min(spentCents / Math.max(receivedCents, 1), 1)
  const headingId = `${id}-title`

  return <section className="campaign-spending" id={id} aria-labelledby={headingId}>
    <header className="campaign-spending-heading">
      <h2 id={headingId}>O caminho do dinheiro</h2>
      <p>{note}</p>
    </header>
    <div className="campaign-balance">
      <dl>
        <div className="campaign-balance-current"><dt>{balanceLabel}</dt><dd>{money(balance)}</dd></div>
        <div><dt>Arrecadado</dt><dd>{money(raised)}</dd></div>
        <div><dt><span className="spending-swatch spending-swatch-paid" aria-hidden="true" />Já gasto</dt><dd>{money(spentCents / 100)}</dd></div>
      </dl>
      {receivedCents > 0 && <div className="campaign-balance-bar" aria-hidden="true">
        <span style={{ width: `${spentShare * 100}%` }} />
      </div>}
      <p>{balance < 0
        ? 'As despesas registradas superam o total arrecadado.'
        : 'O saldo é o que resta após descontar as despesas.'}</p>
    </div>
    <div className="campaign-spending-columns">
      <section className="campaign-spending-list campaign-spending-paid" aria-labelledby={`${id}-paid`}>
        <h3 id={`${id}-paid`}>Onde já foi gasto</h3>
        {paid.length ? <ul>
          {paid.map(({ description, detail, amount }, index) => <li key={index}>
            <div className="campaign-spending-item">
              <Icon name="check" />
              <div><strong>{description}</strong>{detail && <p>{detail}</p>}</div>
            </div>
            <span className="campaign-spending-amount">{money(amount)}</span>
          </li>)}
        </ul> : <p>Ainda não há despesas registradas.</p>}
      </section>
      <section className="campaign-spending-list campaign-spending-planned" aria-labelledby={`${id}-planned`}>
        <h3 id={`${id}-planned`}>Onde vai ser gasto</h3>
        <ul>
          {planned.map(({ description, detail, amount, status = 'Previsto' }) => <li key={description}>
            <div className="campaign-spending-item">
              <Icon name="arrow" />
              <div><strong>{description}</strong>{detail && <p>{detail}</p>}</div>
            </div>
            <div className="campaign-spending-estimate">
              <strong className="campaign-spending-amount">{amount === undefined ? 'A orçar' : money(amount)}</strong>
              <span>{status}</span>
            </div>
          </li>)}
        </ul>
      </section>
    </div>
  </section>
}
