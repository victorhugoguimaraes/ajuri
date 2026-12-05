import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useBackend } from '../backend/BackendContext'
import { api } from '../backend/client'
import { useBadgeNotifications } from '../backend/BadgeNotificationsContext'
import { clearVaultWallet, signInVaultWallet, useWalletConnection } from '../backend/walletSession'
import { accountChanged } from '../backend/sessionEvents'
import { WalletChooser } from '../backend/WalletChooser'
import { installedWallets, walletError } from '../cardano/browserWallet'
import { networkName, type Account } from '../domain/api'
import { campaignPage, campaignSetupPage, type CreatedCampaign } from '../domain/campaigns'
import { Avatar } from '../ui/Avatar'
import { Icon } from '../ui/Icon'
import { ProfileBadges } from './ProfileBadges'
import './account.css'

import type { ProfilePage } from '../domain/models'

const links = [
  { view: 'settings', path: '/perfil/configuracoes', label: 'Configurações', icon: 'settings' },
  { view: 'profile-wallet', path: '/perfil/carteira', label: 'Carteira', icon: 'wallet' },
  { view: 'my-campaigns', path: '/perfil/campanhas', label: 'Minhas campanhas', icon: 'campaign' },
] as const

type AccountNav = (event: MouseEvent<HTMLAnchorElement>, view: ProfilePage | 'login') => void

export function AccountAccess({ onNav, onLogout }: { onNav: AccountNav; onLogout: () => void }) {
  const { state, refresh, flash } = useBackend()
  const { unread } = useBadgeNotifications()
  const [busy, setBusy] = useState(false)
  const details = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (details.current?.open && event.target instanceof Node && !details.current.contains(event.target)) {
        details.current.open = false
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])

  async function logout() {
    setBusy(true)
    try {
      await api('/logout', {})
      clearVaultWallet()
      await refresh()
      accountChanged()
      onLogout()
    } catch (error) {
      flash(error instanceof Error ? error.message : 'Não foi possível sair.')
    } finally {
      setBusy(false)
    }
  }

  if (!state.account) {
    return <a className="account-entry" href="/entrar" onClick={event => onNav(event, 'login')}>Entrar ou criar conta</a>
  }
  const { name } = state.account
  function follow(event: MouseEvent<HTMLAnchorElement>, view: ProfilePage) {
    if (details.current) details.current.open = false
    onNav(event, view)
  }
  return <details className="account-menu" ref={details} onKeyDown={event => {
    if (event.key === 'Escape' && details.current?.open) {
      details.current.open = false
      details.current.querySelector('summary')?.focus()
    }
  }}>
    <summary aria-label={`Abrir menu de ${name}${unread ? `, notificações novas: ${unread}` : ''}`}>
      <Avatar name={name} avatar={state.account.avatar} />
      <span className="account-menu-name">{state.account.nickname || name.split(' ')[0]}</span>
      {unread > 0 && <span className="account-notification-count" aria-hidden="true">{Math.min(99, unread)}{unread > 99 ? '+' : ''}</span>}
    </summary>
    <div className="account-menu-panel">
      <a className="account-menu-profile" href="/perfil" onClick={event => follow(event, 'profile')}><strong>{name}</strong><small>Meu perfil</small></a>
      <a href="/perfil#notificacoes" onClick={() => { if (details.current) details.current.open = false }}>
        <Icon name="bell" />Notificações
        {unread > 0 && <span className="account-notification-count">{unread}</span>}
      </a>
      {links.map(link => <a key={link.view} href={link.path} onClick={event => follow(event, link.view)}><Icon name={link.icon} />{link.label}</a>)}
      <button type="button" onClick={() => void logout()} disabled={busy}><Icon name="logout" />{busy ? 'Saindo…' : 'Sair'}</button>
    </div>
  </details>
}

export function AccountLogin({ onSuccess, campaignAccess = false }: { onSuccess?: () => void; campaignAccess?: boolean }) {
  const { refresh } = useBackend()
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setError('')
    if (register && fields.get('password') !== fields.get('confirmation')) {
      setError('As senhas não são iguais. Confira a confirmação.')
      return
    }
    setBusy(true)
    try {
      await api(register ? '/register' : '/login', {
        username: fields.get('username'),
        password: fields.get('password'),
        ...(register ? { name: fields.get('name') } : {}),
      })
      clearVaultWallet()
      await refresh()
      accountChanged()
      onSuccess?.()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível acessar a conta.')
    } finally {
      setBusy(false)
    }
  }

  function choose(next: boolean) {
    setRegister(next)
    setShowPassword(false)
    setError('')
  }

  return <section className="account-login" id="account-access" aria-labelledby="account-login-title">
    <div className="account-login-main">
      <div className="account-switch" role="group" aria-label="Tipo de acesso">
        <button type="button" aria-pressed={!register} disabled={busy} onClick={() => choose(false)}>Entrar</button>
        <button type="button" aria-pressed={register} disabled={busy} onClick={() => choose(true)}>Cadastrar</button>
      </div>
      <h1 id="account-login-title">{campaignAccess ? 'Criar campanha' : register ? 'Crie sua conta' : 'Entre no Ajuri'}</h1>
      <p>{campaignAccess ? 'Você precisa de uma conta para criar uma campanha. Entre ou cadastre-se para continuar.' : register ? 'Informe seu nome e crie um usuário e uma senha.' : 'Entre para ver seu perfil e suas campanhas.'}</p>
      <form key={String(register)} className="account-form" onSubmit={submit}>
        {register && <label>Seu nome<input name="name" autoComplete="name" maxLength={80} required /></label>}
        <label>Usuário<input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={register ? 3 : undefined} pattern={register ? '[a-zA-Z0-9][a-zA-Z0-9_.-]{2,31}' : undefined} maxLength={32} required /></label>
        {register && <small>Use de 3 a 32 caracteres: letras sem acento, números, ponto, hífen ou sublinhado.</small>}
        <label>Senha<input name="password" type={showPassword ? 'text' : 'password'} autoComplete={register ? 'new-password' : 'current-password'} minLength={register ? 8 : undefined} maxLength={128} aria-describedby={register ? 'account-password-hint' : undefined} required /></label>
        <button className="password-visibility" type="button" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Ocultar senha' : 'Mostrar senha'}</button>
        {register && <label>Confirme sua senha<input name="confirmation" type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} maxLength={128} required /></label>}
        {register && <small id="account-password-hint">Escolha uma senha com pelo menos 8 caracteres.</small>}
        {error && <p className="account-form-error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{busy ? 'Aguarde…' : register ? 'Criar conta' : 'Acessar minha conta'}</button>
      </form>
    </div>
    <div className="account-login-panel">
      <div>
        <h2>Projetos que nascem no bairro</h2>
        <p>Uma horta, uma biblioteca ou uma oficina. No Ajuri, você pode apoiar projetos assim ou reunir ajuda para começar o seu.</p>
      </div>
      <figure className="account-login-photo">
        <img src="/assets/photos/mutirao-horta.jpg" alt="Voluntários trabalhando nos canteiros de uma horta comunitária" width="939" height="701" />
        <figcaption>
          <span>Mutirão numa horta de Buenos Aires.</span>
          <small><a href="https://commons.wikimedia.org/wiki/File:Huerta_agroecol%C3%B3gica.jpg" target="_blank" rel="noreferrer">Foto de LTrus</a>
            {' · '}<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
          </small>
        </figcaption>
      </figure>
    </div>
  </section>
}

function AccountPassword() {
  const { refresh } = useBackend()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  return <details className="account-password">
    <summary>Alterar minha senha</summary>
    <form className="account-form" onSubmit={async event => {
      event.preventDefault()
      const form = event.currentTarget
      const fields = new FormData(form)
      setMessage('')
      setFailed(true)
      if (fields.get('password') !== fields.get('confirmation')) { setMessage('As novas senhas não são iguais.'); return }
      setBusy(true)
      try {
        await api('/account/password', { currentPassword: fields.get('currentPassword'), password: fields.get('password') })
        clearVaultWallet()
        await refresh()
        accountChanged()
        form.reset()
        setFailed(false)
        setMessage('Senha alterada. As outras sessões foram encerradas. Reconecte sua carteira quando precisar usá-la.')
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Não foi possível alterar a senha.') }
      finally { setBusy(false) }
    }}>
      <label>Senha atual<input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required /></label>
      <label>Nova senha<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
      <label>Confirme a nova senha<input name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
      <button className="button primary" disabled={busy}>{busy ? 'Alterando…' : 'Alterar senha'}</button>
      {message && <p role={failed ? 'alert' : 'status'}>{message}</p>}
    </form>
  </details>
}

function AccountSettings({ account }: { account: Account }) {
  const { refresh } = useBackend()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  return <><form className="account-form" onSubmit={async event => {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setMessage('')
    try {
      await api('/profile', fields)
      await refresh()
      const avatarInput = form.querySelector<HTMLInputElement>('input[name="avatar"]')
      if (avatarInput) avatarInput.value = ''
      setFailed(false)
      setMessage('Seu perfil foi atualizado.')
    } catch (error) {
      setFailed(true)
      setMessage(error instanceof Error ? error.message : 'Não foi possível salvar.')
    } finally {
      setBusy(false)
    }
  }}>
    <label>Nome que aparece no Ajuri<input name="name" defaultValue={account.name} autoComplete="name" maxLength={80} required /></label>
    <label>Apelido<input name="nickname" defaultValue={account.nickname} autoComplete="nickname" maxLength={40} /></label>
    <small>Se preenchido, o apelido aparece nos seus comentários.</small>
    <div className="profile-photo-field">
      <Avatar name={account.name} avatar={account.avatar} />
      <label>Foto de perfil<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp" aria-describedby="profile-photo-help" /></label>
    </div>
    <small id="profile-photo-help">JPG, PNG ou WebP de até 5 MB. A foto aparece no perfil e nos comentários.</small>
    {account.avatar && <label className="profile-remove-photo"><input type="checkbox" name="removeAvatar" value="yes" />Remover foto atual</label>}
    <label>Usuário<input value={account.username} readOnly /></label>
    <button className="button primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar configurações'}</button>
    {message && <p className={failed ? 'service-error' : undefined} role={failed ? 'alert' : 'status'}>{message}</p>}
  </form>{!account.canManage && <AccountPassword />}</>
}

type WalletProfile = { walletAddress: string | null }

export function AccountWallet({ onWalletChange }: { onWalletChange?: (address: string | null) => void }) {
  const { state } = useBackend()
  const connection = useWalletConnection()
  const network = state.blockchain.network
  const [profile, setProfile] = useState<WalletProfile>()
  const [wallets, setWallets] = useState<ReturnType<typeof installedWallets>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')

  useEffect(() => {
    let mounted = true
    void api<WalletProfile>('/vault/wallet/session').then(result => {
      if (mounted) {
        setProfile(result)
        if (!result.walletAddress && connection) clearVaultWallet()
        onWalletChange?.(result.walletAddress)
      }
    }).catch(() => {
      if (mounted) setError('Não foi possível consultar a carteira.')
    })
    return () => { mounted = false }
  }, [onWalletChange, state.account?.username, connection?.address])

  async function run(operation: () => Promise<void>) {
    setBusy(true)
    setError('')
    setProgress('')
    try {
      await operation()
      setWallets(undefined)
    } catch (failure) {
      setError(walletError(failure, 'Não foi possível concluir a operação na carteira.', 'signData'))
    } finally {
      setBusy(false)
    }
  }

  return <div className="profile-wallet">
    <p>{onWalletChange ? `Conecte a carteira responsável pela campanha na rede ${networkName(network)}.` : `Conecte uma carteira Cardano na rede ${networkName(network)} para apoiar campanhas.`}</p>
    {profile?.walletAddress && <><strong>{connection?.address === profile.walletAddress ? `${connection.name} conectada` : 'Carteira verificada nesta conta'}</strong><code>{profile.walletAddress}</code>{connection?.address !== profile.walletAddress && <p>Seu endereço foi lembrado. Reconecte a extensão para assinar neste navegador.</p>}</>}
    <div className="account-wallet-actions">
      <button className="button primary" disabled={busy} onClick={() => { setError(''); setWallets(installedWallets()) }}>{profile?.walletAddress ? 'Trocar carteira' : 'Usar ou criar carteira'}</button>
      {profile?.walletAddress && <button className="button secondary" disabled={busy} onClick={() => void run(async () => {
        await api('/vault/wallet/logout', {})
        clearVaultWallet()
        setProfile({ walletAddress: null })
        onWalletChange?.(null)
      })}>Desconectar</button>}
    </div>
    {wallets && <WalletChooser wallets={wallets} network={network} busy={busy} onRefresh={() => setWallets(installedWallets())} onSelect={(id, name) => void run(async () => {
        const { address } = await signInVaultWallet(id, network, name, setProgress)
        setProfile({ walletAddress: address })
        setWallets(undefined)
        onWalletChange?.(address)
      })} />}
    {busy && <p role="status">{progress || 'Confira o pedido na extensão da carteira.'}</p>}
    {error && <p className="service-error" role="alert">{error}</p>}
  </div>
}

function MyCampaigns({ account }: { account: Account }) {
  const [campaigns, setCampaigns] = useState<CreatedCampaign[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    let mounted = true
    void api<CreatedCampaign[]>('/campaigns/mine').then(items => { if (mounted) setCampaigns(items) }).catch(() => {
      if (mounted) setError('Não foi possível carregar suas campanhas.')
    })
    return () => { mounted = false }
  }, [])

  return <>
    <a className="button primary profile-create-button" href="/campanhas/criar">Criar campanha</a>
    {account.canManage && <article className="profile-campaign">
      <h2>Biblioteca de bairro para todo mundo</h2><p>Coletivo Aurora</p>
      <a className="profile-back" href="/gestao/campanha">Gerenciar campanha</a>
    </article>}
    {campaigns?.map(campaign => <article className="profile-campaign" key={campaign.id}>
      <h2>{campaign.title}</h2><p>{campaign.place}, {campaign.category}</p>
      <p>{campaign.status === 'active' ? 'Ativa na Cardano' : 'Rascunho'}</p>
      <div className="profile-campaign-actions">
        <a className="profile-back" href={campaignSetupPage(campaign.id)}>{campaign.status === 'active' ? 'Gerenciar cofre' : 'Configurar cofre'}</a>
        {campaign.status === 'active' && <a className="profile-back" href={campaignPage(campaign.id)}>Ver página pública</a>}
      </div>
    </article>)}
    {campaigns?.length === 0 && !account.canManage && <p>Você ainda não criou uma campanha.</p>}
    {error ? <p role="alert">{error}</p> : !campaigns && <p role="status">Carregando campanhas…</p>}
  </>
}

export function AccountView({ account, page, onNav }: { account: Account; page: ProfilePage; onNav: AccountNav }) {
  if (page === 'profile') return <section className="profile-page">
    <header className="profile-heading"><Avatar name={account.name} avatar={account.avatar} /><div><h1>{account.name}</h1><p>{account.nickname && `${account.nickname} · `}@{account.username}</p></div></header>
    <a className="button primary profile-create-button" href="/campanhas/criar">Criar campanha</a>
    <nav className="profile-links" aria-label="Opções do perfil">
      {links.map(link => <a key={link.view} href={link.path} onClick={event => onNav(event, link.view)}><Icon name={link.icon} /><strong>{link.label}</strong><Icon name="arrow" /></a>)}
    </nav>
    <ProfileBadges key={account.username} />
  </section>

  return <section className="profile-page">
    <a className="profile-back" href="/perfil" onClick={event => onNav(event, 'profile')}>Voltar ao perfil</a>
    <h1>{links.find(link => link.view === page)?.label}</h1>
    {page === 'settings' && <AccountSettings account={account} />}
    {page === 'profile-wallet' && <AccountWallet />}
    {page === 'my-campaigns' && <MyCampaigns account={account} />}
  </section>
}
