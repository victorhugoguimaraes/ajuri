import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../backend/client'
import { signInVaultWallet } from '../backend/walletSession'
import { enableWallet, walletError } from '../cardano/browserWallet'
import type { AdaQuote } from '../domain/adaQuote'
import { explorerTx, networkName, type TestNetwork } from '../domain/api'
import { Icon } from '../ui/Icon'
import { RefreshConfirmationButton } from '../ui/RefreshConfirmationButton'
import { useBackend } from '../backend/BackendContext'
import { money } from '../domain/finance'
import { presentationDonations } from '../domain/mockData'
import { badgeArtwork } from '../domain/badges'
import './campaignVault.css'

type Donation = { txHash: string; amountLovelace: number; source: 'lace' | 'direct' }
type Status = { recipient: string; network: TestNetwork; donations: Donation[]; mine: Donation[] | null; count: number; totalLovelace: number; syncError: boolean }
export type LibraryDonationSummary = { count: number; demonstrationCount: number; totalLovelace: number; brlPerAda?: number }
export const tada = (lovelace: number) => `${(lovelace / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 6 })} tADA`
const receiptsKey = 'ajuri:library-donation-receipts'
const achievementKey = 'ajuri:library-first-donation'
type FirstDonation = { txHash: string; network: TestNetwork; recipient: string }

function savedFirstDonation(): FirstDonation | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(achievementKey) ?? 'null')
    if (value && /^[a-f0-9]{64}$/.test(value.txHash) && ['preprod', 'preview'].includes(value.network)
      && typeof value.recipient === 'string') return value
  } catch { /* A blocked local storage does not prevent donating. */ }
}

function savedReceipts(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(receiptsKey) ?? '[]')
    return Array.isArray(value) ? value.filter(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) : []
  } catch { return [] }
}

export function LibraryDonation({ onSummary }: { onSummary: (summary: LibraryDonationSummary) => void }) {
  const { state } = useBackend()
  const examples = state.contributions.filter(item => presentationDonations.some(donation => donation.label === item.label) && item.status === 'confirmed')
  const [status, setStatus] = useState<Status>()
  const [quote, setQuote] = useState<AdaQuote>()
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  const [statusError, setStatusError] = useState('')
  const [quoteError, setQuoteError] = useState(false)
  const [copied, setCopied] = useState('')
  const [sent, setSent] = useState('')
  const [firstDonation, setFirstDonation] = useState(savedFirstDonation)
  const [localReceipts, setLocalReceipts] = useState(savedReceipts)
  const [history, setHistory] = useState<'mine' | 'all'>('all')
  const [connecting, setConnecting] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const addressField = useRef<HTMLElement>(null)

  const refresh = useCallback(async () => {
    try { setStatus(await api<Status>('/library-donations')); setStatusError('') }
    catch { setStatusError('Não foi possível consultar as doações agora.') }
  }, [])

  const loadQuote = useCallback(async () => {
    try { setQuote(await api<AdaQuote>('/ada-quote')); setQuoteError(false) }
    catch { setQuote(undefined); setQuoteError(true) }
  }, [])

  useEffect(() => {
    void refresh()
    void loadQuote()
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, 12_000)
    return () => window.clearInterval(timer)
  }, [refresh, loadQuote])
  useEffect(() => {
    if (status) onSummary({ count: status.count, demonstrationCount: examples.length, totalLovelace: status.totalLovelace, brlPerAda: quote?.brlPerAda })
  }, [status, quote, onSummary, examples.length])

  const reais = Number(amount)
  const estimate = quote && reais > 0 ? Math.round(reais / quote.brlPerAda * 1_000_000) : 0
  const localMatches = status?.donations.filter(donation => localReceipts.includes(donation.txHash)) ?? []
  const personal = status?.mine ?? localMatches
  const confirmed = [...(status?.donations ?? []), ...personal].some(donation => donation.txHash === sent)
  const visibleDonations = history === 'mine' ? personal : status?.donations ?? []
  const achievementConfirmed = firstDonation && status?.network === firstDonation.network
    && status.recipient === firstDonation.recipient
    && [...status.donations, ...personal].some(donation => donation.txHash === firstDonation.txHash)

  function dismissAchievement() {
    setFirstDonation(undefined)
    try { localStorage.removeItem(achievementKey) } catch { /* Closing remains available without storage. */ }
  }

  async function connectHistory() {
    if (!status || connecting) return
    setConnecting(true)
    setHistoryError('')
    try {
      await signInVaultWallet('lace', status.network, 'Lace')
      await refresh()
    } catch (failure) { setHistoryError(walletError(failure, 'Não foi possível conectar a Lace.', 'signData')) }
    finally { setConnecting(false) }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!status || !quote || !estimate || busy) return
    setBusy(true)
    setError('')
    try {
      setStep('Abra a Lace e autorize a conexão.')
      const wallet = await enableWallet('lace', status.network)
      if (await wallet.getNetworkId() !== 0) throw new Error(`Selecione ${networkName(status.network)} na Lace para usar tADA.`)
      const address = await wallet.getChangeAddress()
      const utxos = await wallet.getUtxos()
      const draft = await api<{ id: string; unsignedTx: string; amountLovelace: number; feeLovelace: string; isFirstDonation: boolean }>('/library-donations/prepare',
        { address, utxos: utxos ?? [], amountBrl: reais, brlPerAda: quote.brlPerAda })
      setStep(`Confira na Lace a doação de ${tada(draft.amountLovelace)} e a taxa de ${tada(Number(draft.feeLovelace))}.`)
      const witnesses = await wallet.signTx(draft.unsignedTx, false)
      setStep('Enviando a doação à Cardano…')
      const { txHash } = await api<{ txHash: string }>('/library-donations/submit', { id: draft.id, witnesses })
      setSent(txHash)
      if (draft.isFirstDonation) {
        const achievement = { txHash, network: status.network, recipient: status.recipient }
        setFirstDonation(achievement)
        try { localStorage.setItem(achievementKey, JSON.stringify(achievement)) } catch { /* The notification still works in this page. */ }
      }
      const next = [txHash, ...localReceipts.filter(hash => hash !== txHash)].slice(0, 50)
      setLocalReceipts(next)
      try { localStorage.setItem(receiptsKey, JSON.stringify(next)) } catch { /* The connected wallet can still recover history. */ }
      setHistory('mine')
      setAmount('')
      await refresh()
    } catch (failure) {
      setError(walletError(failure, 'Não foi possível enviar a doação pela Lace.', 'signTx'))
      if (failure instanceof ApiError && failure.message.startsWith('A cotação mudou')) void loadQuote()
    } finally {
      setBusy(false)
      setStep('')
    }
  }

  async function copyAddress() {
    if (!status) return
    try { await navigator.clipboard.writeText(status.recipient); setCopied('Endereço copiado.') }
    catch {
      const field = addressField.current
      const selection = window.getSelection()
      if (!field || !selection) { setCopied('Selecione o endereço para copiar.'); return }
      const range = document.createRange()
      range.selectNodeContents(field)
      selection.removeAllRanges()
      selection.addRange(range)
      setCopied('Endereço selecionado para copiar.')
    }
  }

  return <section id="apoio" className="vault library-donation" aria-labelledby="library-donation-title">
    {achievementConfirmed && <aside className="donation-achievement" role="status" aria-live="polite" aria-label="Badge de primeira doação">
      <img src={`data:image/svg+xml,${encodeURIComponent(badgeArtwork('support'))}`} width="64" height="64" alt="" />
      <div><small>Você ganhou uma badge</small><strong>Primeira doação</strong>
        <p>Seu primeiro apoio à Biblioteca foi confirmado na {networkName(firstDonation.network)}.</p>
        <a href={explorerTx(firstDonation.network, firstDonation.txHash)} target="_blank" rel="noreferrer">Ver doação</a>
      </div>
      <button type="button" className="donation-achievement-close" aria-label="Fechar notificação da badge" onClick={dismissAchievement}>×</button>
    </aside>}
    <div className="vault-ledger">
      <h2 id="library-donation-title">Doar para a Biblioteca</h2>
      <p>Envie tADA na {status ? networkName(status.network) : 'rede Cardano configurada'}. A conversão usa a cotação da ADA como referência.</p>
      <div className="vault-support-grid">
        <form className="vault-support-choice account-form" onSubmit={event => void send(event)}>
          <h3>Doar com a Lace</h3>
          <label>Valor em reais (R$)<input type="number" inputMode="decimal" min="0.01" max="10000000" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} /></label>
          <output aria-live="polite">{estimate ? `≈ ${tada(estimate)}` : 'Informe o valor para ver a conversão.'}</output>
          {quoteError && <p role="status">Cotação indisponível. <button type="button" className="vault-text-button" onClick={() => void loadQuote()}>Consultar novamente</button></p>}
          <button className="button primary" disabled={busy || !status || Boolean(statusError) || !estimate}>Confirmar na Lace</button>
          {step && <p role="status">{step}</p>}
          {error && <p role="alert" className="vault-error">{error}</p>}
        </form>
        <div className="vault-support-choice">
          <h3>Enviar pela sua carteira</h3>
          <p>Copie o endereço e envie tADA na rede indicada. O Ajuri registra a doação automaticamente como <strong>Doador anônimo</strong>. A transação continua pública na Cardano.</p>
          {status && !statusError && <>
            <span className="library-donation-address-label">Endereço da Biblioteca</span>
            <div className="library-donation-address">
              <code ref={addressField}>{status.recipient}</code>
              <button type="button" className="vault-icon-button" title="Copiar endereço" aria-label="Copiar endereço da Biblioteca" onClick={() => void copyAddress()}>
                <Icon name={copied === 'Endereço copiado.' ? 'check' : 'copy'} />
              </button>
            </div>
            <small role="status">{copied}</small>
          </>}
        </div>
      </div>
      {sent && status && <div className={`vault-chain-status ${confirmed ? 'vault-chain-status-confirmed' : 'vault-chain-status-pending'}`} role="status">
        <span className={confirmed ? 'vault-chain-check' : 'vault-chain-spinner'} aria-hidden="true">{confirmed ? '✓' : ''}</span>
        <div><strong>{confirmed ? 'Doação confirmada' : 'Aguardando confirmação na Cardano'}</strong>
          <a href={explorerTx(status.network, sent)} target="_blank" rel="noreferrer">Ver transação</a></div>
      </div>}
      <div className="vault-expense-heading"><h3>Histórico de doações</h3><RefreshConfirmationButton refreshing={refreshing} onClick={() => {
        setRefreshing(true)
        void refresh().finally(() => setRefreshing(false))
      }} /></div>
      <div className="library-donation-history-tabs" role="group" aria-label="Ver doações">
        <button type="button" aria-pressed={history === 'mine'} onClick={() => setHistory('mine')}>Minhas doações</button>
        <button type="button" aria-pressed={history === 'all'} onClick={() => setHistory('all')}>Doações já feitas</button>
      </div>
      {(statusError || status?.syncError) && <p role="status">A consulta à Cardano está indisponível agora. O Ajuri vai tentar novamente.</p>}
      {history === 'mine' && status && !status.mine && <p>Conecte a Lace para ver também os envios anteriores da sua carteira. <button type="button" className="vault-text-button" disabled={connecting} onClick={() => void connectHistory()}>{connecting ? 'Confira a Lace…' : 'Conectar Lace'}</button></p>}
      {history === 'mine' && historyError && <p role="alert" className="vault-error">{historyError}</p>}
      {visibleDonations.length > 0 && status && <ul className="vault-expense-list">{visibleDonations.map(donation => <li key={donation.txHash}>
        <div className="vault-expense-summary"><strong>{history === 'mine' ? 'Sua doação' : donation.source === 'direct' ? 'Doador anônimo' : 'Doação via Lace'}</strong>
          <div className="library-donation-value">
            <b>{quote ? `≈ ${money(donation.amountLovelace / 1_000_000 * quote.brlPerAda)}` : tada(donation.amountLovelace)}</b>
            {quote && <small>{tada(donation.amountLovelace)}</small>}
          </div>
        </div>
        <a href={explorerTx(status.network, donation.txHash)} target="_blank" rel="noreferrer">Ver transação</a>
      </li>)}</ul>}
      {status && !status.syncError && !visibleDonations.length && <p>{history === 'mine' ? 'Nenhuma doação sua confirmada nesta lista.' : 'Nenhuma doação confirmada ainda.'}</p>}
      {history === 'all' && status && status.count > status.donations.length && <small>Exibindo as {status.donations.length} doações mais recentes.</small>}
      {history === 'all' && examples.length > 0 && <section aria-labelledby="library-example-donations">
        <div className="vault-expense-heading"><h4 id="library-example-donations">Apoios da comunidade</h4><small>Demonstração</small></div>
        <ul className="vault-expense-list">{examples.map(item => <li key={item.id}>
          <div className="vault-expense-summary"><strong>{item.label}</strong>
            <div className="library-donation-value"><b>{money(item.amount)}</b>
              {quote && <small>≈ {(item.amount / quote.brlPerAda).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} tADA</small>}
            </div>
          </div>
          <small>{item.date}</small>
        </li>)}</ul>
      </section>}
    </div>
  </section>
}
