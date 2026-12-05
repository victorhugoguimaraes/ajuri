import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { ProfilePage, View } from './domain/models'
import { summarizeLedger } from './domain/finance'
import { campaignSetupPage } from './domain/campaigns'
import { BrandSignature } from './ui/BrandMark'
import { Icon } from './ui/Icon'
import { OverviewView } from './views/OverviewView'
import { CampaignView } from './views/CampaignView'
import { GovernanceView } from './views/GovernanceView'
import { FinanceView } from './views/FinanceView'
import { LandingView } from './views/LandingView'
import { SearchView } from './views/SearchView'
import { PublicCampaignView } from './views/PublicCampaignView'
import { ExampleCampaignView } from './views/ExampleCampaignView'
import { exampleProjectPage, exampleProjects } from './domain/exampleProjects'
import { BackendProvider, useBackend } from './backend/BackendContext'
import { AccountAccess, AccountLogin, AccountView } from './views/AccountView'
import { CampaignSetup, CreateCampaign, CreatedCampaignView } from './views/CampaignCreation'
import { BadgeNotificationsProvider } from './backend/BadgeNotificationsContext'
import { ServicePanel } from './backend/ServicePanel'
import { readState } from './backend/client'
import { observeAccountChanges } from './backend/sessionEvents'
import { clearVaultWallet } from './backend/walletSession'
import { saveRecord } from './backend/records'
import type { AppSnapshot } from './domain/api'
import { accountReturnPath, CommentLoginNavigation, routeHashTarget } from './navigation'

const paths: Record<View, string> = {
  landing: '/', search: '/campanhas', 'campaign-public': '/campanhas/biblioteca', overview: '/gestao',
  campaign: '/gestao/campanha', governance: '/gestao/governanca', finance: '/gestao/financas', publications: '/gestao/publicacoes',
  login: '/entrar', profile: '/perfil', settings: '/perfil/configuracoes', 'profile-wallet': '/perfil/carteira', 'my-campaigns': '/perfil/campanhas',
  'create-campaign': '/campanhas/criar', 'created-campaign': '/campanhas/ver', 'campaign-setup': '/campanhas/configurar',
}
const titles: Record<View, string> = {
  landing: 'Campanhas comunitárias', search: 'Explorar campanhas', 'campaign-public': 'Biblioteca do Jardim Aurora',
  overview: 'Visão geral', campaign: 'Gestão da campanha', governance: 'Propostas', finance: 'Finanças', publications: 'Publicações',
  login: 'Entrar', profile: 'Meu perfil', settings: 'Configurações', 'profile-wallet': 'Carteira', 'my-campaigns': 'Minhas campanhas',
  'create-campaign': 'Criar campanha', 'created-campaign': 'Campanha', 'campaign-setup': 'Gerenciar cofre',
}
const isProfilePage = (view: View): view is ProfilePage => ['profile', 'settings', 'profile-wallet', 'my-campaigns'].includes(view)
function currentRoute() {
  const { pathname, search, hash } = window.location
  const path = pathname.replace(/\/$/, '') || '/'
  const exampleProject = exampleProjects.find(project => exampleProjectPage(project.id) === path)
  const legacyPublications = (path === '/gestao' || path.startsWith('/gestao/')) && hash === '#account-access'
  const view = legacyPublications ? 'publications'
    : exampleProject ? 'campaign-public'
    : (Object.entries(paths).find(([, candidate]) => candidate === path)?.[0] as View | undefined) ?? 'landing'
  return { view, exampleProject, search, hash, href: pathname + search + hash }
}

function followRoute<T extends string>(event: MouseEvent<HTMLAnchorElement>, view: T, onNav: (view: T) => void) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  onNav(view)
}

export default function App() {
  const [state,setState]=useState<AppSnapshot|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('')
  const latestRead = useRef(0)
  const refresh=useCallback(async()=>{
    const request = ++latestRead.current
    const next = await readState()
    if (request === latestRead.current) { setState(next); setError('') }
  },[])
  useEffect(()=>{void refresh().catch(e=>setError(e.message))},[refresh])
  useEffect(() => observeAccountChanges(() => {
    clearVaultWallet()
    void refresh().catch(() => {})
  }), [refresh])
  useEffect(() => {
    const check = () => { if (!document.hidden) void refresh().catch(() => {}) }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 60000)
    return () => { window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); clearInterval(timer) }
  }, [refresh])
  useEffect(() => { clearVaultWallet() }, [state?.account?.username])
  useEffect(()=>{if(!notice)return;const id=window.setTimeout(()=>setNotice(''),5000);return()=>clearTimeout(id)},[notice])
  const mutate=async(record:Record<string,unknown>)=>{setNotice(await saveRecord(record, refresh))}
  if(!state)return <main className="backend-loading"><h1>Ajuri</h1><p role="status">{error||'Conectando ao Ajuri…'}</p>{error&&<button className="button primary" onClick={()=>void refresh().catch(e=>setError(e.message))}>Tentar novamente</button>}</main>
  return <BackendProvider value={{state,refresh,mutate,flash:setNotice}}>{notice&&<div className="toast" role="status">{notice}</div>}<BadgeNotificationsProvider><Application /></BadgeNotificationsProvider></BackendProvider>
}

function Application() {
  const [{ view, exampleProject, search, hash, href }, setRoute] = useState(currentRoute)
  const routeChanged = useRef(false)
  const {state,mutate,flash}=useBackend()
  const {contributions,votes:votedProposalIds}=state
  const expenses=state.expenses.reduce((sum,item)=>sum+item.amount,0)
  const ledger = useMemo(() => summarizeLedger({ contributions, expenses, goal: state.campaign.goal }), [contributions,expenses,state.campaign.goal])
  const navigate = useCallback((destination: string, replace = false) => {
    if (destination !== currentRoute().href) {
      if (replace) window.history.replaceState(null, '', destination)
      else window.history.pushState(null, '', destination)
      routeChanged.current = true
      setRoute(currentRoute())
    }
    window.scrollTo(0, 0)
  }, [])
  const nav = (next: View, fragment?: string) => navigate(fragment ? `${paths[next]}#${fragment}` : paths[next])
  useEffect(() => {
    const restore = () => setRoute(currentRoute())
    window.addEventListener('popstate', restore)
    window.addEventListener('hashchange', restore)
    return () => {
      window.removeEventListener('popstate', restore)
      window.removeEventListener('hashchange', restore)
    }
  }, [])
  useEffect(() => {
    document.title = `${exampleProject?.title ?? titles[view]} | Ajuri`
    if (view === 'publications' && hash === '#account-access') {
      window.history.replaceState(null, '', paths.publications)
      setRoute(currentRoute())
    }
    if (routeChanged.current) {
      routeChanged.current = false
      document.querySelector('main')?.focus({ preventScroll: true })
    }
  }, [view, exampleProject, href, hash])
  useEffect(() => {
    if (!hash) return
    const id = routeHashTarget(hash)
    const scrollToHash = () => {
      const target = document.getElementById(id)
      if (!target) return false
      target.scrollIntoView()
      return true
    }
    if (scrollToHash()) return
    const main = document.querySelector('main')
    if (!main) return
    const observer = new MutationObserver(() => { if (scrollToHash()) observer.disconnect() })
    observer.observe(main, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [href, hash])
  useEffect(() => {
    if (view === 'login' && state.account) navigate(accountReturnPath(search), true)
  }, [view, state.account, search, navigate])
  const handleConfirm = (id:number) => { void mutate({kind:'confirm',id}).catch(e=>flash(e.message)) }
  const handleVote = (id:number) => { void mutate({kind:'vote',id}).catch(e=>flash(e.message)) }

  const accountNav = (event: MouseEvent<HTMLAnchorElement>, next: ProfilePage | 'login') => followRoute(event, next, nav)
  const accountAccess = <AccountAccess onNav={accountNav} onLogout={() => nav('landing')} />
  if (view === 'landing') return <LandingView onExplore={event => followRoute(event, 'search', nav)} onCreate={event => followRoute(event, 'create-campaign', nav)} accountAccess={accountAccess} onOpenCampaign={event => {
    const { pathname, search, hash } = event.currentTarget
    followRoute(event, pathname + search + hash, navigate)
  }} />
  if (view === 'campaign-setup') {
    const id = new URLSearchParams(search).get('id')
    const management = id ? campaignSetupPage(id) : '/perfil/campanhas'
    return <div className="app-shell workspace-campaign">
      <WorkspaceNavigation view={view} onNav={nav} accountAccess={accountAccess} campaignWorkspace={{ management, hash, navigate }} />
      <main className="main-content" id="workspace-content" tabIndex={-1}>
        <CampaignSetup key={search} signedIn={Boolean(state.account)} navigate={navigate} />
        <footer className="discovery-footer workspace-footer"><BrandSignature tagline /></footer>
      </main>
    </div>
  }
  if (view === 'search' || view === 'campaign-public' || view === 'created-campaign' || view === 'create-campaign' || view === 'login' || isProfilePage(view)) return (
    <div className={view === 'search' ? 'discovery-shell' : 'discovery-shell discovery-top-navigation'}>
      <header className="discovery-header">
        <a className="discovery-brand" href="/" aria-label="Página inicial do Ajuri" onClick={event => followRoute(event, 'landing', nav)}><BrandSignature /></a>
        <nav aria-label="Navegação pública">
          <a href="/campanhas" aria-current={view === 'search' ? 'page' : undefined} onClick={event => followRoute(event, 'search', nav)}>Explorar campanhas</a>
          <a href="/campanhas/criar" aria-current={view === 'create-campaign' ? 'page' : undefined} onClick={event => followRoute(event, 'create-campaign', nav)}>Criar campanha</a>
          <div className="discovery-account">{accountAccess}</div>
        </nav>
      </header>
      <CommentLoginNavigation.Provider value={navigate}><main tabIndex={-1}>
        {view === 'search' ? <SearchView onOpenCampaign={() => nav('campaign-public')} />
          : exampleProject ? <ExampleCampaignView project={exampleProject} />
          : view === 'campaign-public' ? <PublicCampaignView />
          : view === 'create-campaign' ? <CreateCampaign signedIn={Boolean(state.account)} />
          : view === 'created-campaign' ? <CreatedCampaignView key={search} signedIn={Boolean(state.account)} />
          : view === 'login' ? !state.account && <AccountLogin />
          : state.account ? <AccountView key={state.account.username} account={state.account} page={view} onNav={accountNav} />
          : <AccountLogin />}
      </main></CommentLoginNavigation.Provider>
      <footer className="discovery-footer"><BrandSignature tagline /></footer>
    </div>
  )
  return (
    <div className={`app-shell workspace-${view}`}>
      <WorkspaceNavigation view={view} onNav={nav} accountAccess={accountAccess} />
      <main className="main-content" id="workspace-content" tabIndex={-1}>
        {!state.session.authenticated ? state.account ? <section className="profile-page">
          <h1>Gestão da campanha</h1>
          <p>Esta área é para quem organiza a campanha.</p>
          <a className="button primary" href="/perfil/campanhas" onClick={event => accountNav(event, 'my-campaigns')}>Minhas campanhas</a>
          {state.campaign.id === 'aurora-biblioteca' && <p><a className="profile-back" href={`${paths['campaign-public']}#transparencia`} onClick={event => followRoute(event, 'campaign-public', next => nav(next, 'transparencia'))}>Ver histórico público da biblioteca</a></p>}
        </section> : <AccountLogin /> : <>
          {view === 'overview' && <OverviewView confirmed={ledger.confirmed} pending={ledger.pending} expenses={expenses} onNav={nav} />}
          {view === 'campaign' && <CampaignView confirmed={ledger.confirmed} pending={ledger.pending} disputed={ledger.disputed} progress={ledger.progress} contributions={contributions} onConfirm={handleConfirm} onNav={nav} />}
          {view === 'governance' && <GovernanceView proposals={state.proposals} votedProposalIds={votedProposalIds} onVote={handleVote} />}
          {view === 'finance' && <FinanceView confirmed={ledger.confirmed} expenses={expenses} contributions={contributions} />}
          <div hidden={view !== 'publications'}><ServicePanel active={view === 'publications'} /></div>
        </>}
        <footer className="discovery-footer workspace-footer"><BrandSignature tagline /><span>Coletivo Aurora</span></footer>
      </main>
    </div>
  )
}

function WorkspaceNavigation({ view, onNav, accountAccess, campaignWorkspace }: { view: View; onNav: (view: View) => void; accountAccess: React.ReactNode;
  campaignWorkspace?: { management: string; hash: string; navigate: (href: string) => void } }) {
  const {state}=useBackend()
  const sections: { view: View; label: string; icon: string }[] = [
    { view: 'overview', label: 'Visão geral', icon: 'home' },
    { view: 'campaign', label: 'Campanha', icon: 'campaign' },
    { view: 'governance', label: 'Propostas', icon: 'vote' },
    { view: 'finance', label: 'Finanças', icon: 'wallet' },
    { view: 'publications', label: 'Publicações', icon: 'publish' },
  ]
  return <header className="workspace-navigation">
    <a className="workspace-skip" href="#workspace-content">Pular para o conteúdo</a>
    <div className="workspace-masthead">
      <div className="workspace-identity">
        <a className="workspace-logo" href="/" aria-label="Página inicial do Ajuri" onClick={event => followRoute(event, 'landing', onNav)}><BrandSignature /></a>
        <div className="workspace-community"><span>{campaignWorkspace ? 'Gestão da campanha' : 'Gestão da comunidade'}</span><strong>{campaignWorkspace ? state.account?.name ?? 'Ajuri' : 'Coletivo Aurora'}</strong></div>
      </div>
      <div className="workspace-account">
        <a className="workspace-explore" href="/campanhas" onClick={event => followRoute(event, 'search', onNav)}>Explorar campanhas</a>
        {accountAccess}
      </div>
    </div>
    {campaignWorkspace ? state.account && <div className="workspace-nav-row"><nav className="workspace-tabs" aria-label="Gestão da campanha">
      {[
        { hash: '#visao-geral', label: 'Visão geral', icon: 'home' },
        { hash: '#cofre-gestao', label: 'Cofre', icon: 'wallet' },
        { hash: '#despesas', label: 'Despesas e votação', icon: 'vote' },
        { hash: '#movimentacao', label: 'Finanças', icon: 'campaign' },
        { hash: '#publicacoes', label: 'Publicações', icon: 'publish' },
      ].map(section => {
        const href = campaignWorkspace.management + section.hash
        const active = campaignWorkspace.hash.startsWith('#despesa-') ? section.hash === '#despesas' : (campaignWorkspace.hash || '#visao-geral') === section.hash
        return <a key={section.hash} href={href} aria-current={active ? 'page' : undefined} onClick={event => {
          if (currentRoute().href !== href) followRoute(event, href, campaignWorkspace.navigate)
        }}><Icon name={section.icon} /><span>{section.label}</span></a>
      })}
    </nav></div> : state.session.authenticated && <div className="workspace-nav-row"><nav className="workspace-tabs" aria-label="Gestão da comunidade">{sections.map(section => <a key={section.view} href={paths[section.view]} aria-current={view === section.view ? 'page' : undefined} onClick={event => followRoute(event, section.view, onNav)}><Icon name={section.icon} /><span>{section.label}</span></a>)}</nav></div>}
  </header>
}
