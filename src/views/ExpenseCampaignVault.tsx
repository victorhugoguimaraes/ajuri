import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { api } from '../backend/client'
import { clearVaultWallet, signInVaultWallet, useWalletConnection } from '../backend/walletSession'
import { WalletChooser } from '../backend/WalletChooser'
import { installedWallets, walletError } from '../cardano/browserWallet'
import type { AdaQuote } from '../domain/adaQuote'
import { explorerTx, networkName, type TestNetwork } from '../domain/api'
import { campaignExpensePage, campaignSetupPage } from '../domain/campaigns'
import { money } from '../domain/finance'
import { RefreshConfirmationButton } from '../ui/RefreshConfirmationButton'
import './campaignVault.css'

type Action = { kind: 'reference' | 'open' | 'deposit' | 'propose' | 'vote' | 'replace' | 'pay' | 'close' | 'claim' | 'reject'; donor?: string; amount?: number; voter?: string; support?: boolean; old?: string }
type Expense = { id: string; description: string; amountLovelace: number; amountCents: number | null; supplier: string; hasBudget: number; hasPhoto: number; status: 'draft' | 'voting' | 'approved' | 'paid'; rejected: boolean; paymentTxHash: string | null; finalReceiptHash: string | null; draw?: { candidates: unknown[]; nextBlock: number; blockHash: string | null; first: string[] | null; second: string[] | null } | null }
type ActiveExpense = { first: string[]; second: string[]; ballots: { voter: string; support: boolean }[]; recipient: string; amount: number; deadline: number }
type Status = {
  network: TestNetwork; available: boolean; address: string; balance: number | null; opened: boolean; configured: boolean; owner: boolean
  organizer: string | null; organizerAddress: string | null
  walletAddress: string | null; walletSigner?: string | null; receipts: { action: string; txHash: string }[]
  pending: { id: string; action: Action; txHash: string } | null; notice?: string
  datum: { donations: { donor: string; amount: number }[]; paid: number; active: ActiveExpense | null; closed: boolean; claimed: string[] } | null
  activeExpenseId: string | null
}
type Draft = { id: string; unsignedTx: string; feeLovelace: string; referenceReserveLovelace?: string; expiresAt: number; action: Action }
const ada = (lovelace: number | null) => lovelace === null ? 'Consultando…' : `${(lovelace / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 6 })} tADA`
export type ExpenseCampaignSummary = { raised: string; balance: string; donors: string; planned: string; closed: boolean }

export function ExpenseCampaignVault({ id, area, onOpened, navigate, dashboard }: { id: string; area: 'setup' | 'support' | 'review' | 'management'; onOpened?: () => void; navigate?: (href: string) => void; dashboard?: (summary: ExpenseCampaignSummary) => ReactNode }) {
  const base = `/expense-vault/campaigns/${encodeURIComponent(id)}`
  const connection = useWalletConnection()
  const [status, setStatus] = useState<Status>()
  const [options, setOptions] = useState<ReturnType<typeof installedWallets> | null>(null)
  const [draft, setDraft] = useState<Draft>()
  const [adaQuote, setAdaQuote] = useState<AdaQuote | null>(null)
  const [amount, setAmount] = useState('2')
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [copyNotice, setCopyNotice] = useState('')
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [receiptFiles, setReceiptFiles] = useState<Record<string, File | null>>({})
  const refreshExpenses = useCallback(async () => {
    if (area !== 'setup') setExpenses(await api<Expense[]>(`${base}/expenses`))
  }, [area, base])
  const refresh = useCallback(async () => {
    const next = await api<Status>(base)
    setStatus(next)
    await refreshExpenses().catch(() => {})
    if (next.opened) onOpened?.()
  }, [base, onOpened, refreshExpenses])
  useEffect(() => {
    void refresh().catch(error => setError(error instanceof Error ? error.message : 'Não foi possível consultar o cofre.'))
    const timer = window.setInterval(() => { if (!document.hidden) void refresh().catch(() => {}) }, 12000)
    return () => window.clearInterval(timer)
  }, [refresh])
  useEffect(() => {
    if (!draft) return
    let active = true
    setAdaQuote(null)
    void api<AdaQuote>('/ada-quote').then(quote => { if (active) setAdaQuote(quote) }).catch(() => {})
    return () => { active = false }
  }, [draft])
  const connected = connection && connection.address === status?.walletAddress ? connection : undefined
  const wrongOrganizerWallet = Boolean(area === 'setup' && status?.configured && status.walletSigner && status.organizer
    && status.walletSigner !== status.organizer)

  async function run(work: () => Promise<void>) {
    setError('')
    setBusy(true)
    try { await work() }
    catch (failure) { setError(walletError(failure, 'Não foi possível concluir a operação.')) }
    finally { setBusy(false) }
  }
  async function connect(walletId: string, name: string) {
    await run(async () => {
      if (!status) throw new Error('Aguarde a consulta do cofre.')
      await signInVaultWallet(walletId, status.network, name)
      setOptions(null)
      await refresh()
    })
  }
  async function prepare(action: Action, expenseId?: string) {
    await run(async () => {
      if (!connected) throw new Error('Conecte a carteira.')
      const { wallet, rawAddress } = connected
      if (await wallet.getNetworkId() !== 0 || await wallet.getChangeAddress() !== rawAddress) {
        clearVaultWallet()
        throw new Error('A carteira mudou. Reconecte na rede indicada pelo Ajuri.')
      }
      const [utxos, collateral] = await Promise.all([
        wallet.getUtxos(),
        action.kind === 'reference' || action.kind === 'open' || typeof wallet.getCollateral !== 'function'
          ? Promise.resolve([]) : wallet.getCollateral().catch(() => []),
      ])
      setDraft(await api<Draft>(`${base}/prepare`, { action, expenseId, utxos: utxos ?? [], collateral: collateral ?? [] }))
    })
  }
  async function submit() {
    await run(async () => {
      if (!connected || !draft) throw new Error('Prepare a operação e conecte a carteira.')
      const witnesses = await connected.wallet.signTx(draft.unsignedTx, false)
      try { await api(`${base}/submit`, { id: draft.id, witnesses }) }
      finally { setDraft(undefined); await refresh() }
    })
  }
  async function configure() {
    await run(async () => { await api(`${base}/configure`, {}); await refresh() })
  }
  async function resetOrganizer() {
    await run(async () => { await api(`${base}/reset`, {}); setDraft(undefined); await refresh() })
  }
  async function disconnectWallet() {
    await run(async () => {
      await api('/vault/wallet/logout', {})
      clearVaultWallet()
      setDraft(undefined)
      setOptions(null)
      await refresh()
    })
  }
  async function copyAddress(address: string, label: string) {
    try {
      await navigator.clipboard.writeText(address)
      setCopyNotice(`${label} copiado.`)
    } catch {
      setError('Não foi possível copiar o endereço. Selecione o texto e copie manualmente.')
    }
  }
  async function attachReceipt(expenseId: string) {
    await run(async () => {
      const file = receiptFiles[expenseId]
      if (!file) throw new Error('Selecione o comprovante final.')
      const form = new FormData()
      form.set('expenseId', expenseId)
      form.set('receipt', file)
      await api(`${base}/receipt`, form)
      await refreshExpenses()
    })
  }
  const referenceReceipt = status?.receipts.find(item => item.action === 'reference')
  const hasReference = Boolean(referenceReceipt)
  const nextAction: Action | undefined = area === 'setup' && status?.configured && !status.opened
    ? !hasReference ? { kind: 'reference' } : { kind: 'open' }
    : area === 'support' && status?.opened && connected && !status.datum?.closed
      ? { kind: 'deposit', donor: status.walletSigner ?? undefined, amount: Math.round(Number(amount) * 1_000_000) }
      : undefined
  const donations = status?.datum?.donations ?? []
  const alreadyDonated = Boolean(status?.walletSigner && donations.some(item => item.donor === status.walletSigner))
  const minimumDonation = alreadyDonated ? 0.000001 : 2
  const totalDonated = donations.reduce((sum, item) => sum + item.amount, 0)
  const active = status?.datum?.active
  const canVote = alreadyDonated && status?.walletSigner !== active?.recipient
  const selected = Boolean(canVote && status?.walletSigner && active && [...active.first, ...active.second].includes(status.walletSigner))
  const voted = Boolean(status?.walletSigner && active?.ballots.some(ballot => ballot.voter === status.walletSigner))
  const majority = (panel: string[]) => Boolean(active && active.ballots.filter(ballot => ballot.support && panel.includes(ballot.voter)).length > panel.length / 2)
  const approved = Boolean(active && majority(active.first) && majority(active.second))
  const canStillApprove = (panel: string[]) => Boolean(active && active.ballots.filter(ballot => ballot.support && panel.includes(ballot.voter)).length
    + panel.filter(voter => !active.ballots.some(ballot => ballot.voter === voter)).length > panel.length / 2)
  const decisivelyRejected = Boolean(active && (!canStillApprove(active.first) || !canStillApprove(active.second)))
  const shortAddress = (address: string) => `${address.slice(0, 12)}…${address.slice(-8)}`
  const draftReview = draft && <div className={`vault-outcome ${area === 'setup' ? 'vault-setup-review' : ''}`}>
    <h3>Revise antes de assinar</h3>
    <p>Taxa estimada: {ada(Number(draft.feeLovelace))}{adaQuote && Number.isFinite(Number(draft.feeLovelace)) ? ` (≈ ${money(Number(draft.feeLovelace) / 1_000_000 * adaQuote.brlPerAda)})` : ''}.</p>
    {draft.action.kind === 'reference' && draft.referenceReserveLovelace && <p>A referência do contrato usa {ada(Number(draft.referenceReserveLovelace))} em uma saída técnica da sua própria carteira. Esse valor não é taxa nem doação.</p>}
    {adaQuote && <small>Conversão pela cotação da ADA em reais. tADA não tem valor monetário.</small>}
    <div className="vault-actions"><button className="button primary" disabled={busy} onClick={() => void submit()}>Assinar e enviar</button><button className="button secondary" disabled={busy} onClick={() => setDraft(undefined)}>Cancelar revisão</button></div>
  </div>

  return <>{dashboard?.({ raised: ada(status ? totalDonated : null), balance: ada(status?.balance ?? null),
    donors: status ? String(donations.length) : '—', planned: String(expenses.filter(expense => expense.status === 'draft').length), closed: Boolean(status?.datum?.closed) })}
  <section className={`vault ${area === 'setup' ? 'vault-setup' : ''}`} id={area === 'support' ? 'cofre' : 'cofre-gestao'} aria-labelledby="expense-vault-title">
    {area === 'setup' ? <header className="vault-setup-header">
      <div><h2 id="expense-vault-title">Ativar o cofre</h2><p>Prepare o endereço da campanha para receber doações com proteção na Cardano.</p></div>
      <span className="vault-setup-network">{status ? networkName(status.network) : 'Cardano'}</span>
    </header> : <header className="vault-header">
      <div>
        <h2 id="expense-vault-title">{area === 'support' ? 'Doar para o cofre' : 'Cofre da campanha'}</h2>
        <p>Esta campanha tem um endereço próprio de contrato. A comunidade aprova cada despesa antes do pagamento ao fornecedor.</p>
      </div>
      <div className="vault-balance"><span>Saldo no contrato</span><strong>{ada(status?.balance ?? null)}</strong><small>Rede {status ? networkName(status.network) : 'Cardano'}</small></div>
    </header>}
    <div className="vault-ledger">
      {status?.pending && <div className="vault-chain-status vault-chain-status-pending" role="status" aria-live="polite">
        <span className="vault-chain-spinner" aria-hidden="true" />
        <div><strong>{status.pending.action.kind === 'reference' ? 'Aguardando confirmação do contrato na Cardano' : 'Aguardando confirmação na Cardano'}</strong>
          <p>A consulta é automática a cada 12 segundos. <a href={explorerTx(status.network, status.pending.txHash)} target="_blank" rel="noreferrer">Ver transação</a></p>
          <div className="vault-actions"><RefreshConfirmationButton refreshing={refreshing} disabled={busy} onClick={() => {
            setRefreshing(true)
            void run(refresh).finally(() => setRefreshing(false))
          }} />
            {connected && <button type="button" className="button secondary" disabled={busy} onClick={() => void run(async () => { await api(`${base}/submit`, { id: status.pending!.id }); await refresh() })}>Reenviar a mesma transação</button>}</div>
        </div>
      </div>}
      {area === 'setup' && status && referenceReceipt && !status.pending && !status.opened && <div className="vault-chain-status vault-chain-status-confirmed" role="status" aria-live="polite"><span className="vault-chain-check" aria-hidden="true">✓</span><div><strong>Contrato confirmado na Cardano</strong><p>A referência foi publicada. <a href={explorerTx(status.network, referenceReceipt.txHash)} target="_blank" rel="noreferrer">Ver transação</a></p></div></div>}
      {area === 'setup' && status?.opened && <div className="vault-setup-complete"><span className="vault-chain-check" aria-hidden="true">✓</span><div><strong>Cofre ativo</strong><p>O endereço da campanha já pode receber doações.</p></div><a className="button secondary" href={`/campanhas/ver?id=${encodeURIComponent(id)}`}>Ver campanha</a></div>}
      {status?.notice && <p role="status">{status.notice}</p>}
      {area === 'setup' ? <>
        <div className="vault-setup-wallet">
          <div className="vault-setup-wallet-icon" aria-hidden="true">◈</div>
          <div className="vault-setup-wallet-copy"><span>Carteira que assina</span><strong>{connected ? connection?.name ?? 'Carteira conectada' : status?.walletAddress ? 'Reconecte para continuar' : 'Nenhuma carteira conectada'}</strong>
            {status?.walletAddress && <small title={status.walletAddress}>{shortAddress(status.walletAddress)}</small>}</div>
          <div className="vault-setup-wallet-actions"><button type="button" className="button secondary" disabled={busy || !status} onClick={() => setOptions(installedWallets())}>{connected ? 'Trocar' : status?.walletAddress ? 'Reconectar' : 'Conectar carteira'}</button>
            {status?.walletAddress && <button type="button" className="vault-text-button" disabled={busy} onClick={() => void disconnectWallet()}>Desconectar</button>}</div>
        </div>
        {options && status && <WalletChooser wallets={options} network={status.network} busy={busy} onRefresh={() => setOptions(installedWallets())} onSelect={(walletId, name) => void connect(walletId, name)} />}
        {wrongOrganizerWallet && <div className="vault-setup-warning" role="alert"><strong>Esta é outra carteira.</strong><p>Para continuar, conecte a responsável vinculada ao cofre ou use a conta atual antes de publicar.</p>
          {status?.owner && !status.pending && !status.receipts.length && <button className="button secondary" disabled={busy} onClick={() => void configure()}>Usar esta carteira como responsável</button>}</div>}
        {!status?.opened && !status?.pending && !draft && <div className="vault-setup-next">
          <span className="vault-setup-step">{!status?.configured ? 'Etapa 1 de 3' : !hasReference ? 'Etapa 2 de 3' : 'Etapa 3 de 3'}</span>
          <h3>{!status?.configured ? 'Vincule a carteira responsável' : !hasReference ? 'Publique o contrato' : 'Abra o cofre da campanha'}</h3>
          <p>{!status?.configured ? 'Ela assina a criação e a gestão. As doações serão enviadas para o cofre exclusivo da campanha.' : !hasReference ? 'A Cardano precisa registrar a referência do contrato antes da abertura do cofre.' : 'O contrato foi publicado. Assine a abertura para a campanha começar a receber doações.'}</p>
          {status?.owner && connected && !status.configured && <button className="button primary" disabled={busy} onClick={() => void configure()}>Vincular e criar endereço</button>}
          {status?.owner && connected && nextAction && <button className="button primary" disabled={busy || wrongOrganizerWallet} onClick={() => void prepare(nextAction)}>{hasReference ? 'Preparar abertura' : 'Preparar publicação'}</button>}
          {!connected && <button className="button primary" disabled={busy || !status} onClick={() => setOptions(installedWallets())}>Conectar para continuar</button>}
        </div>}
        {draftReview}
        {status?.configured && status.address && <details className="vault-setup-details"><summary>Endereços e detalhes do cofre</summary>
          <p>As doações ficam no endereço do contrato. A carteira responsável apenas assina as operações.</p>
          <div className="vault-setup-address"><span>Endereço do cofre</span><code>{status.address}</code><button type="button" className="vault-text-button" onClick={() => void copyAddress(status.address, 'Endereço do cofre')}>Copiar endereço</button></div>
          {status.organizerAddress && <div className="vault-setup-address"><span>Carteira responsável</span><code>{status.organizerAddress}</code><button type="button" className="vault-text-button" onClick={() => void copyAddress(status.organizerAddress!, 'Carteira responsável')}>Copiar endereço</button></div>}
          {status.owner && !status.opened && !status.pending && !status.receipts.length && <button type="button" className="vault-text-button" disabled={busy} onClick={() => void resetOrganizer()}>Desvincular responsável deste rascunho</button>}
          {copyNotice && <small role="status">{copyNotice}</small>}
        </details>}
      </> : <div className="vault-login">
        <div><h3>Sua carteira para assinar</h3><p>{status?.walletAddress ? <code>{status.walletAddress}</code> : 'Conecte uma carteira na rede Cardano indicada.'}</p></div>
        <button type="button" className="button secondary" disabled={busy || !status} onClick={() => setOptions(installedWallets())}>{connected ? 'Trocar carteira' : 'Conectar carteira'}</button>
        {status?.walletAddress && <button type="button" className="vault-text-button" disabled={busy} onClick={() => void disconnectWallet()}>Desconectar carteira do Ajuri</button>}
      </div>}
      {area !== 'setup' && options && status && <WalletChooser wallets={options} network={status.network} busy={busy} onRefresh={() => setOptions(installedWallets())} onSelect={(walletId, name) => void connect(walletId, name)} />}
      {area === 'support' && <>
        <p>Doe o valor que escolher. O mínimo para a primeira doação é 2 tADA; cada doador mantém uma reserva de 2 tADA para eventual devolução.</p>
        <label>Valor da doação em tADA <input type="number" min={minimumDonation} step="0.000001" value={amount} onChange={event => setAmount(event.target.value)} /></label>
        <p><a href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">Obter tADA no faucet oficial</a></p>
        {nextAction && !status?.pending && <button className="button primary" disabled={busy || !Number.isFinite(nextAction.amount) || (nextAction.amount ?? 0) < minimumDonation * 1_000_000} onClick={() => void prepare(nextAction)}>Preparar doação</button>}
        {status?.datum?.closed && status.walletSigner && donations.some(item => item.donor === status.walletSigner) && !status.datum.claimed.includes(status.walletSigner)
          && <button className="button primary" disabled={busy || !connected || Boolean(status.pending)} onClick={() => void prepare({ kind: 'claim', donor: status.walletSigner! })}>Solicitar devolução proporcional</button>}
      </>}
      {area !== 'setup' && <>
        <div className="vault-expense-heading" id="despesas">
          <h3>Despesas e aprovação</h3>
          {status?.owner && (area === 'management' ? !status.datum?.closed && <a className="button primary" href={campaignExpensePage(id)} onClick={event => {
            if (!navigate || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            navigate(campaignExpensePage(id))
          }}>Nova despesa</a> : <a className="button secondary" href={campaignSetupPage(id)}>Gerenciar campanha</a>)}
        </div>
        <p>As despesas planejadas ficam públicas. Quando uma votação é aberta, só doadores podem votar e o fornecedor fica fora da votação da própria despesa.</p>
        {connected && canVote && <button className="button secondary" disabled={busy} onClick={() => void run(async () => { await api(`${base}/join`, {}); await refresh() })}>Inscrever-se para os sorteios</button>}
        {selected && !voted && !status?.pending && active && <div className="vault-actions">
          <button className="button primary" disabled={busy} onClick={() => void prepare({ kind: 'vote', voter: status.walletSigner!, support: true })}>Aprovar despesa</button>
          <button className="button secondary" disabled={busy} onClick={() => void prepare({ kind: 'vote', voter: status.walletSigner!, support: false })}>Rejeitar despesa</button>
        </div>}
        {active && <p>Votos: grupo de doadores {active.ballots.filter(ballot => ballot.support && active.first.includes(ballot.voter)).length}/{active.first.length}; grupo público {active.ballots.filter(ballot => ballot.support && active.second.includes(ballot.voter)).length}/{active.second.length}. Prazo: {new Date(active.deadline).toLocaleString('pt-BR')}.</p>}
        {area === 'management' && status?.owner && active && Date.now() > active.deadline + 2000 && !status.pending &&
          <div><h4>Substituir ausência</h4>{[...active.first, ...active.second].filter(wallet => !active.ballots.some(ballot => ballot.voter === wallet)).map(wallet =>
            <button key={wallet} className="button secondary" disabled={busy || !connected} onClick={() => void prepare({ kind: 'replace', old: wallet })}>Sortear substituto para {wallet.slice(0, 10)}…</button>)}</div>}
        {area === 'management' && status?.owner && approved && !status?.pending && <button className="button primary" disabled={busy || !connected} onClick={() => void prepare({ kind: 'pay' })}>Preparar pagamento ao fornecedor</button>}
        {area === 'management' && status?.owner && decisivelyRejected && Date.now() > active!.deadline + 2000 && !status?.pending && <button className="button secondary" disabled={busy || !connected} onClick={() => void prepare({ kind: 'reject' })}>Encerrar despesa rejeitada</button>}
        {area === 'management' && status?.owner && status?.datum && !active && !status.datum.closed && donations.length > 0 &&
          <button className="button secondary" disabled={busy || !connected || Boolean(status.pending)} onClick={() => void prepare({ kind: 'close' })}>Encerrar campanha e liberar devoluções</button>}
        <ul className="vault-expense-list">{expenses.map(expense => <li id={`despesa-${expense.id}`} key={expense.id}>
          <div className="vault-expense-summary"><strong>{expense.description}</strong><span>{expense.rejected ? 'Rejeitada' : { draft: 'Planejada', voting: 'Em votação', approved: 'Aprovada', paid: 'Paga' }[expense.status]}</span></div>
          <p className="vault-expense-amount">{expense.amountCents == null ? ada(expense.amountLovelace) : <>{money(expense.amountCents / 100)} <small>{ada(expense.amountLovelace)}</small></>}</p>
          <details className="vault-expense-supplier"><summary>Carteira do fornecedor</summary><code>{expense.supplier}</code></details>
          {expense.hasPhoto ? <img className="vault-expense-photo" src={`/api/expense-vault/expenses/${expense.id}/photo`} alt={`Foto da despesa: ${expense.description}`} loading="lazy" />
            : expense.hasBudget ? <p><a href={`/api/expense-vault/expenses/${expense.id}/budget`} target="_blank" rel="noreferrer">Ver orçamento anexado</a></p> : null}
          {expense.draw && <details><summary>Auditar sorteio</summary><p>Lista congelada: {expense.draw.candidates.length} participantes. Bloco futuro: {expense.draw.nextBlock}; hash: {expense.draw.blockHash ?? 'aguardando bloco'}.</p><p>Grupo de doadores: {expense.draw.first?.join(', ') ?? 'pendente'}</p><p>Grupo público: {expense.draw.second?.join(', ') ?? 'pendente'}</p></details>}
          {area === 'management' && status?.owner && expense.status === 'draft' && !active && !status.pending && !status.datum?.closed && (expense.draw
            ? <button className="button primary" disabled={busy || !connected} onClick={() => void prepare({ kind: 'propose' }, expense.id)}>Publicar votação na Cardano</button>
            : <button className="button secondary" disabled={busy} onClick={() => void run(async () => { await api(`${base}/draw`, { expenseId: expense.id }); await refreshExpenses() })}>Iniciar sorteio para votação</button>)}
          {expense.paymentTxHash && status && <p>Pagamento confirmado: <a href={explorerTx(status.network, expense.paymentTxHash)} target="_blank" rel="noreferrer">Ver na Cardano</a></p>}
          {expense.status === 'paid' && (expense.finalReceiptHash
            ? <p>Comprovante final: <a href={`/api/expense-vault/expenses/${expense.id}/receipt`} target="_blank" rel="noreferrer">abrir documento</a> · <code>{expense.finalReceiptHash}</code></p>
            : <p role="status">Comprovante final pendente.</p>)}
          {area === 'management' && status?.owner && expense.status === 'paid' && !expense.finalReceiptHash && <div>
            <input aria-label={`Comprovante de ${expense.description}`} type="file" accept="application/pdf,image/png,image/jpeg" onChange={event => setReceiptFiles(previous => ({ ...previous, [expense.id]: event.target.files?.[0] ?? null }))} />
            <button className="button secondary" disabled={busy || !receiptFiles[expense.id]} onClick={() => void attachReceipt(expense.id)}>Anexar nota fiscal ou comprovante</button>
          </div>}
        </li>)}</ul>
      </>}
      {area !== 'setup' && draftReview}
      {area === 'management' && <section id="movimentacao"><h3>Movimentação</h3><p>Total doado: {ada(totalDonated)} · Total pago: {ada(status?.datum?.paid ?? 0)} · Saldo atual: {ada(status?.balance ?? null)}</p></section>}
      {area !== 'setup' && (area === 'management' || Boolean(status?.receipts.length)) && <section id="publicacoes"><h3>Transações confirmadas</h3>
        {status?.receipts.length ? <ol>{status.receipts.map((receipt, index) => <li key={`${receipt.txHash}-${index}`}>{receipt.action}: <a href={explorerTx(status.network, receipt.txHash)} target="_blank" rel="noreferrer">{receipt.txHash.slice(0, 16)}…</a></li>)}</ol> : <p>{status ? 'Nenhuma transação confirmada.' : 'Consultando a Cardano…'}</p>}
      </section>}
      {busy && area !== 'setup' && <p role="status">Aguarde a carteira e a rede.</p>}
      {error && <p className="vault-error" role="alert">{error}</p>}
    </div>
  </section></>
}
