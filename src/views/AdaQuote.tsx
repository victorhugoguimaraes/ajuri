import { useId, useState } from 'react'
import { api } from '../backend/client'
import type { AdaQuote as Quote } from '../domain/adaQuote'
import { money } from '../domain/finance'

const formatTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const formatAda = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 })

function parseReais(value: string) {
  const entered = value.trim()
  if (!/^\d+(?:[,.]\d{0,2})?$/.test(entered)) return null
  const cents = Math.round(Number(entered.replace(',', '.')) * 100)
  return Number.isSafeInteger(cents) ? cents : null
}

export function AdaQuote() {
  const inputId = useId()
  const feeId = `${inputId}-fee`
  const noteId = `${inputId}-note`
  const [amount, setAmount] = useState('30')
  const [fee, setFee] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const amountCents = parseReais(amount)
  const feeCents = parseReais(fee)
  const invalidAmount = Boolean(amount.trim()) && amountCents === null
  const invalidFee = Boolean(fee.trim()) && feeCents === null
  const ada = amountCents !== null && quote && state === 'ready'
    ? amountCents / 100 / quote.brlPerAda
    : NaN
  const total = amountCents !== null && feeCents !== null ? amountCents + feeCents : NaN

  async function refresh() {
    setState('loading')
    try {
      setQuote(await api<Quote>('/ada-quote'))
      setState('ready')
    } catch {
      setQuote(undefined)
      setState('error')
    }
  }

  return <details className="vault-details" onToggle={event => {
    if (event.currentTarget.open && state !== 'loading') void refresh()
  }}>
    <summary>Converter reais em ADA</summary>
    <p>Digite quanto quer apoiar em reais. A conversão usa a cotação de ADA como referência. O cofre usa tADA, sem valor monetário.</p>
    <div className="ada-quote-values">
      <label htmlFor={inputId}>Valor em reais (R$)
        <input id={inputId} type="text" inputMode="decimal" placeholder="30,00" value={amount}
          aria-invalid={invalidAmount || undefined}
          aria-describedby={invalidAmount ? `${inputId}-error` : undefined}
          onChange={event => setAmount(event.target.value)} />
      </label>
      {invalidAmount && <small id={`${inputId}-error`}>Digite um valor como 30 ou 30,50.</small>}
      <output htmlFor={inputId} aria-label="Quantidade estimada em ADA" aria-describedby={noteId}>
        {Number.isFinite(ada) ? <>≈ {formatAda.format(ada)} ADA<sup aria-hidden="true">*</sup></> : '—'}
      </output>
      {state === 'loading' && <small role="status">Consultando cotação…</small>}
      {state === 'error' && <small role="status">A cotação está indisponível. <button type="button" className="vault-text-button" onClick={() => void refresh()}>Consultar novamente</button></small>}
      {quote && state === 'ready' &&
        <small>Referência de mercado da Coinbase · Consultada em {formatTime.format(new Date(quote.retrievedAt))}.</small>
      }
      <div className="ada-quote-fee">
        <label htmlFor={feeId}>Taxa de compra em reais (opcional)
          <input id={feeId} type="text" inputMode="decimal" placeholder="Ex.: 2,00" value={fee}
            aria-invalid={invalidFee || undefined}
            aria-describedby={invalidFee ? `${feeId}-error` : noteId}
            onChange={event => setFee(event.target.value)} />
        </label>
        {invalidFee && <small id={`${feeId}-error`}>Informe a taxa em reais, como 2,00.</small>}
        {Number.isSafeInteger(total) && <div className="ada-quote-purchase-total">
          <label htmlFor={`${feeId}-total`}>Total estimado com a taxa</label>
          <output id={`${feeId}-total`} htmlFor={`${inputId} ${feeId}`} aria-describedby={noteId}>
            {money(total / 100)}<sup aria-hidden="true">*</sup>
          </output>
        </div>}
      </div>
      <small id={noteId}>* Se precisar comprar ADA, consulte a taxa na plataforma de compra e informe o valor acima. Confira também o preço final e se há taxa para enviar à sua carteira Cardano.</small>
      {quote && state === 'ready' && <button type="button" className="vault-text-button" onClick={() => void refresh()}>Atualizar cotação</button>}
    </div>
  </details>
}
