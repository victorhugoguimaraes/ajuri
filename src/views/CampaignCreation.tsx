import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../backend/client'
import { campaignCategories, campaignExpensePage, campaignPhotoLimit, campaignPage, campaignReviewPage, campaignSetupPage, type CreatedCampaign } from '../domain/campaigns'
import { money } from '../domain/finance'
import { AccountLogin, AccountWallet } from './AccountView'
import { CampaignVault } from './CampaignVault'
import { ExpenseCampaignVault, type ExpenseCampaignSummary } from './ExpenseCampaignVault'
import { Metric, PageHeader } from '../ui/Shared'
import { Icon } from '../ui/Icon'
import { useBackend } from '../backend/BackendContext'
import { networkName } from '../domain/api'
import { CampaignComments } from './CampaignComments'

export function CreateCampaign({ signedIn }: { signedIn: boolean }) {
  const [id] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState<{ file: File; url: string }>()
  const photoInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!photo) { setPreview(undefined); return }
    const url = URL.createObjectURL(photo)
    setPreview({ file: photo, url })
    return () => URL.revokeObjectURL(url)
  }, [photo])

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    fields.set('id', id)
    if (photo) fields.set('photo', photo)
    else fields.delete('photo')
    setBusy(true)
    setError('')
    try {
      const campaign = await api<CreatedCampaign>('/campaigns', fields)
      window.location.assign(campaignSetupPage(campaign.id))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível salvar o rascunho.')
      setBusy(false)
    }
  }

  if (!signedIn) return <AccountLogin campaignAccess />
  return <section className="profile-page campaign-create">
    <a className="profile-back" href="/perfil/campanhas">Minhas campanhas</a>
    <h1>Criar campanha</h1>
    <p>Conte o que sua comunidade quer fazer e quanto precisa arrecadar.</p>
    <h2>Do rascunho à publicação</h2>
    <ol>
      <li>Salve o rascunho sem conectar uma carteira.</li>
      <li>Conecte sua carteira na rede Cardano indicada. O Ajuri cria um endereço de contrato exclusivo para o cofre da campanha.</li>
      <li>A campanha entra no catálogo quando a Cardano confirmar a abertura. Cada despesa passa por votação de dois grupos antes do pagamento.</li>
    </ol>
    <form className="account-form" onSubmit={publish}>
      <label>Nome da campanha<input name="title" maxLength={100} required /></label>
      <label>Foto de capa (opcional)<input ref={photoInput} name="photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} aria-describedby={photoError ? 'campaign-photo-help campaign-photo-error' : 'campaign-photo-help'} onChange={event => {
        const file = event.currentTarget.files?.[0]
        setError('')
        if (file && (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > campaignPhotoLimit)) {
          event.currentTarget.value = ''
          setPhoto(null)
          setPhotoError('Nenhuma foto selecionada. Escolha uma imagem JPG, PNG ou WebP de até 5 MB.')
          return
        }
        setPhotoError('')
        setPhoto(file ?? null)
      }} /></label>
      <small id="campaign-photo-help">Mostre o lugar, a comunidade ou o projeto. JPG, PNG ou WebP, até 5 MB.</small>
      {photoError && <p id="campaign-photo-error" className="account-form-error" role="alert">{photoError}</p>}
      {preview && preview.file === photo && <div className="campaign-photo-preview"><img src={preview.url} alt="Prévia da foto de capa da campanha" /><button type="button" className="button secondary" disabled={busy} onClick={() => { setPhoto(null); if (photoInput.current) photoInput.current.value = '' }}>Remover foto</button></div>}
      <div className="campaign-create-fields">
        <label>Local<input name="place" placeholder="Bairro ou cidade" maxLength={100} required /></label>
        <label>Tema<select name="category" defaultValue="" required>
          <option value="" disabled>Selecione</option>
          {campaignCategories.map(category => <option key={category}>{category}</option>)}
        </select></label>
      </div>
      <label>Meta em reais<input name="goal" type="number" inputMode="decimal" min="0.01" max="10000000" step="0.01" required aria-describedby="campaign-goal-help" /></label>
      <small id="campaign-goal-help">A meta informa quanto o projeto precisa. Os apoios pelo cofre usam tADA, sem valor monetário.</small>
      <label>Sobre a campanha<textarea name="description" rows={5} maxLength={2000} required /></label>
      {error && <p className="account-form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar rascunho'}</button>
    </form>
  </section>
}

function useCreatedCampaign<T extends CreatedCampaign>(id: string | null, suffix = '') {
  const [result, setResult] = useState<{ campaign: T } | { error: string }>()
  useEffect(() => {
    if (!id) return
    let mounted = true
    void api<T>(`/campaigns/${encodeURIComponent(id)}${suffix}`).then(campaign => {
      if (mounted) setResult({ campaign })
    }).catch(error => {
      if (mounted) setResult({ error: error instanceof Error ? error.message : 'Não foi possível consultar a campanha.' })
    })
    return () => { mounted = false }
  }, [id, suffix])
  return result
}

function vaultLinks(id: string) {
  return { id, page: campaignPage(id), reviewPage: campaignReviewPage(id) }
}

function ConfigureVault({ id, onConfigured }: { id: string; onConfigured: () => void }) {
  const { state } = useBackend()
  const [wallet, setWallet] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <section className="profile-page campaign-create" aria-labelledby="configure-vault-title">
    <h2 id="configure-vault-title">Configurar as duas carteiras do cofre</h2>
    <p>Use a rede {networkName(state.blockchain.network)} da Cardano. Você dá a primeira aprovação e a outra pessoa dá a segunda.</p>
    <h3>1. Conecte a sua carteira</h3>
    <AccountWallet onWalletChange={setWallet} />
    <form className="account-form" onSubmit={async event => {
      event.preventDefault()
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      setBusy(true)
      setError('')
      try {
        await api(`/vault/campaigns/${encodeURIComponent(id)}/configure`, fields)
        onConfigured()
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'Não foi possível configurar o cofre.')
      } finally {
        setBusy(false)
      }
    }}>
      <h3>2. Informe a carteira da outra pessoa</h3>
      <label>Endereço da carteira de quem dá a segunda aprovação<input name="communityAddress" spellCheck={false} maxLength={230} placeholder="addr_test1…" required aria-describedby="community-address-help" /></label>
      <small id="community-address-help">Peça à pessoa para selecionar {networkName(state.blockchain.network)} na carteira e copiar o endereço da seção Receber. Confira os dois endereços antes de confirmar. Eles ficam gravados no cofre quando você publicar.</small>
      <small>Depois de confirmar as carteiras, prepare a publicação e assine com a sua carteira.</small>
      {error && <p className="account-form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy || !wallet}>{busy ? 'Configurando…' : 'Confirmar carteiras'}</button>
    </form>
  </section>
}

export function CampaignSetup({ signedIn, navigate }: { signedIn: boolean; navigate: (href: string) => void }) {
  return signedIn ? <SignedInCampaignSetup navigate={navigate} /> : <AccountLogin campaignAccess />
}

function SignedInCampaignSetup({ navigate }: { navigate: (href: string) => void }) {
  const params = new URLSearchParams(window.location.search)
  const id = params.get('id')
  const result = useCreatedCampaign<CreatedCampaign & { vaultConfigured: boolean }>(id, '/manage')
  const [configured, setConfigured] = useState(false)
  const [opened, setOpened] = useState(false)
  const campaign = result && 'campaign' in result ? result.campaign : undefined
  if (campaign?.status === 'active' && campaign.vaultVersion === 2 && params.get('publicar') === 'despesa') {
    return <CampaignExpenseForm campaign={campaign} navigate={navigate} />
  }
  if (campaign?.vaultVersion === 2 && (campaign.status === 'active' || opened)) {
    return <div className="page campaign-management created-campaign-management">
      <ExpenseCampaignVault id={campaign.id} area="management" navigate={navigate}
        dashboard={summary => <CreatedCampaignDashboard campaign={campaign} summary={summary} navigate={navigate} />} />
    </div>
  }
  return <div className="page public-campaign">
    <div className="catalogue-heading">
      <a className="profile-back" href="/perfil/campanhas">Minhas campanhas</a>
      <h1>{campaign?.title ?? 'Ativar campanha'}</h1>
      {campaign?.status === 'active' && <p>Gerenciamento da campanha · <a href={campaignPage(campaign.id)}>Ver página pública</a></p>}
      {campaign?.image && <img className="campaign-cover-photo" src={campaign.image} alt={`Foto da campanha ${campaign.title}`} />}
      {campaign?.status === 'draft' && !(configured || campaign.vaultConfigured) && <p>Rascunho salvo. Conecte a carteira responsável para publicar o cofre.</p>}
      {(!id || result && 'error' in result) && <p role="alert">{result && 'error' in result ? result.error : 'Campanha não encontrada.'}</p>}
      {id && !result && <p role="status">Carregando campanha…</p>}
    </div>
    {campaign && (campaign.vaultVersion === 2
      ? <ExpenseCampaignVault id={campaign.id} area="setup" onOpened={() => {
        setOpened(true)
        navigate(`${campaignSetupPage(campaign.id)}#visao-geral`)
      }} />
      : configured || campaign.vaultConfigured ? <CampaignVault area="management" campaign={vaultLinks(campaign.id)} />
      : <ConfigureVault id={campaign.id} onConfigured={() => setConfigured(true)} />)}
  </div>
}

function CreatedCampaignDashboard({ campaign, summary, navigate }: { campaign: CreatedCampaign; summary: ExpenseCampaignSummary; navigate: (href: string) => void }) {
  return <section id="visao-geral">
    <a className="profile-back" href="/perfil/campanhas">Minhas campanhas</a>
    <PageHeader illustration="doacao" title="Gestão da campanha" description={`${campaign.title}, ${campaign.place}.`} action={
      <div className="campaign-header-actions">
        <a className="button primary" href="#despesas">Ver despesas e votação</a>
        <a className="button secondary" href="#cofre-gestao">Gerenciar cofre</a>
        <a className="button secondary" href={campaignPage(campaign.id)}>Ver página pública</a>
      </div>
    } />
    <div className="campaign-status-bar"><span className="status-pill"><span className="dot" />{summary.closed ? 'Campanha encerrada' : 'Campanha ativa'}</span>
      <a className="campaign-demo-note" href="#publicacoes">Ver publicações na Cardano <Icon name="arrow" /></a>
    </div>
    <section className="campaign-metrics" aria-label="Números da campanha">
      <Metric label="Total doado" value={summary.raised} detail="Doações confirmadas na Cardano" accent="green" />
      <Metric label="Saldo do cofre" value={summary.balance} detail="Saldo confirmado na Cardano" accent="yellow" />
      <Metric label="Doadores" value={summary.donors} detail="Carteiras com doação confirmada" accent="blue" />
    </section>
    <div className="campaign-command-grid">
      <section className="panel campaign-goal"><span className="panel-kicker">Meta da campanha</span><h3>{money(campaign.goal)}</h3><p>{campaign.description}</p></section>
      <section className="panel campaign-next"><h3>Ações da campanha</h3>
        {!summary.closed && <button type="button" onClick={() => navigate(campaignExpensePage(campaign.id))}><span className="campaign-task-icon"><Icon name="publish" /></span><span><strong>Publicar despesa planejada</strong><small>Adicione o valor, o fornecedor e uma foto opcional</small></span><Icon name="arrow" /></button>}
        <a href="#despesas"><span className="campaign-task-icon"><Icon name="vote" /></span><span><strong>Gerenciar sorteios e votações</strong><small>{summary.planned} despesas planejadas</small></span><Icon name="arrow" /></a>
        <a href="#movimentacao"><span className="campaign-task-icon"><Icon name="wallet" /></span><span><strong>Conferir movimentação</strong><small>Doações, pagamentos e saldo do cofre</small></span><Icon name="arrow" /></a>
      </section>
    </div>
  </section>
}

function CampaignExpenseForm({ campaign, navigate }: { campaign: CreatedCampaign; navigate: (href: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { flash } = useBackend()
  const management = campaignSetupPage(campaign.id)

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const photo = form.get('photo')
    if (photo instanceof File && !photo.name) form.delete('photo')
    setBusy(true)
    setError('')
    try {
      const expense = await api<{ id: string }>(`/expense-vault/campaigns/${encodeURIComponent(campaign.id)}/expenses`, form)
      flash('Despesa planejada publicada.')
      navigate(`${management}#despesa-${expense.id}`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível publicar a despesa.')
    } finally { setBusy(false) }
  }

  return <div className="page"><section className="profile-page campaign-create">
    <a className="profile-back" href={management} onClick={event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      navigate(management)
    }}>Voltar ao gerenciamento</a>
    <h1>Publicar despesa planejada</h1>
    <p>{campaign.title}</p>
    <form className="account-form" onSubmit={event => void publish(event)}>
      <label>Descrição<input name="description" maxLength={300} required /></label>
      <label>Valor em reais (R$)<input name="amountBrl" type="number" inputMode="decimal" min="0.01" max={campaign.goal} step="0.01" required aria-describedby="expense-goal-limit" /></label>
      <small id="expense-goal-limit">Limite por despesa de {money(campaign.goal)}, a meta da campanha. O valor em tADA é fixado pela cotação de ADA no momento da publicação.</small>
      <label>Endereço da carteira do fornecedor<input name="supplier" maxLength={230} spellCheck={false} required /></label>
      <label>Foto da despesa (opcional)<input type="file" name="photo" accept="image/jpeg,image/png" aria-describedby="expense-photo-help" /></label>
      <small id="expense-photo-help">A foto fica visível na página da campanha. Use JPEG ou PNG de até 5 MB.</small>
      {error && <p className="account-form-error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Publicando…' : 'Publicar despesa planejada'}</button>
    </form>
  </section></div>
}

export function CreatedCampaignView({ signedIn }: { signedIn: boolean }) {
  const params = new URLSearchParams(window.location.search)
  const id = params.get('id')
  const review = params.get('aprovar') === '1'
  const result = useCreatedCampaign<CreatedCampaign>(id)
  const campaign = result && 'campaign' in result ? result.campaign : undefined
  const intro = (supportLink?: ReactNode) => <article className="profile-page campaign-create">
    <a className="profile-back" href="/campanhas">Voltar às campanhas</a>
    {!id || result && 'error' in result ? <h1>{result && 'error' in result ? result.error : 'Campanha não encontrada.'}</h1>
      : campaign ? <>
        <p>{campaign.place}, {campaign.category}</p>
        <h1>{campaign.title}</h1>
        {campaign.image && <img className="campaign-cover-photo" src={campaign.image} alt={`Foto da campanha ${campaign.title}`} />}
        <p className="campaign-created-description">{campaign.description}</p>
        <p>Meta do projeto em reais <strong>{money(campaign.goal)}</strong></p>
        <p>Os apoios pelo cofre usam tADA, sem valor monetário.</p>
        {review ? <a className="button primary" href="#cofre">Abrir aprovação</a> : supportLink}
        <p><a className="profile-back" href="#campaign-comments">Ver comentários da campanha</a></p>
      </> : <p role="status">Carregando campanha…</p>}
  </article>
  return <div className="page public-campaign">
    {campaign && !review ? campaign.vaultVersion === 2
      ? <>{intro(<a className="button primary" href="#cofre">Doar para o cofre</a>)}<ExpenseCampaignVault id={campaign.id} area="support" /></>
      : <CampaignVault area="support" campaign={vaultLinks(campaign.id)} beforeVault={intro} /> : intro()}
    {campaign && review && <div id="cofre">
      {signedIn ? campaign.vaultVersion === 2
        ? <ExpenseCampaignVault id={campaign.id} area="review" />
        : <CampaignVault area="review" campaign={vaultLinks(campaign.id)} /> : <AccountLogin />}
    </div>}
    {campaign && <CampaignComments key={campaign.id} campaign={campaign.id} />}
  </div>
}
