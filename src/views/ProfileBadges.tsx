import { useEffect, useState } from 'react'
import { api } from '../backend/client'
import { useBackend } from '../backend/BackendContext'
import { refreshBadgeNotifications, useBadgeNotifications } from '../backend/BadgeNotificationsContext'
import { explorerTx } from '../domain/api'
import { badgeArtwork, badgeKinds, type Badge, type BadgeKind, type BadgeResponse } from '../domain/badges'
import './profileBadges.css'

function BadgeArt({ kind }: { kind: BadgeKind }) {
  return <img className="profile-badge-art" src={`data:image/svg+xml,${encodeURIComponent(badgeArtwork(kind))}`} width="64" height="64" alt="" />
}

function BadgeInbox() {
  const { items, unread } = useBadgeNotifications()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function markRead() {
    setBusy(true)
    setError('')
    try {
      await api('/badge-notifications/read', { ids: items.filter(item => !item.seen).map(item => item.id) })
      refreshBadgeNotifications()
    } catch {
      setError('Não foi possível marcar as notificações como lidas.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="badge-inbox" id="notificacoes" aria-labelledby="badge-inbox-title">
    <div className="badge-inbox-heading">
      <h2 id="badge-inbox-title">Notificações</h2>
      {unread > 0 && <button className="button secondary" type="button" disabled={busy} onClick={() => void markRead()}>
        Marcar como lidas
      </button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {items.length ? <ul>
      {items.map(item => <li key={item.id} data-unread={!item.seen}>
        <BadgeArt kind={item.kind} />
        <div><strong>Você ganhou {item.kind === 'support' ? badgeKinds.support.name : item.title}</strong>
          {item.kind === 'support' && <span>{item.title}</span>}
          {item.rank !== null && <span>{item.rank}º lugar no ranking</span>}
        </div>
        {!item.seen && <small>Nova</small>}
      </li>)}
    </ul> : <p>Quando você ganhar uma badge, ela aparece aqui.</p>}
  </section>
}

const featuredKinds = ['three_campaigns', 'first_comment', 'top_three'] as const

export function ProfileBadges() {
  const { state } = useBackend()
  const { unread } = useBadgeNotifications()
  const [result, setResult] = useState<BadgeResponse>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function claim(badge: Badge) {
    setBusy(true)
    setError('')
    try {
      setResult(await api<BadgeResponse>(`/badges/${encodeURIComponent(badge.campaign)}/claim`, {}))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível consultar a emissão do NFT.')
      const latest = await api<BadgeResponse>('/badges').catch(() => undefined)
      if (latest) setResult(latest)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (busy) return
    let active = true
    void api<BadgeResponse>('/badges').then(data => { if (active) setResult(data) })
      .catch(() => { if (active) setError('Não foi possível consultar suas badges.') })
    return () => { active = false }
  }, [unread, busy])

  return <>
    <section className="profile-badges" id="badges" aria-labelledby="profile-badges-title">
      <h2 id="profile-badges-title">Minhas badges</h2>
      <p>Ganhe badges ao participar do Ajuri e resgate as conquistas como NFTs na sua carteira Cardano.</p>
      {error && <p role="alert">{error}</p>}
      {!result && !error && <p role="status">Carregando badges…</p>}
      <ul className="badge-collection">
        {featuredKinds.map(kind => {
          const unlocked = result?.badges.some(badge => badge.kind === kind)
          return <li key={kind}>
            <BadgeArt kind={kind} />
            <strong>{badgeKinds[kind].name}</strong>
            <p>{badgeKinds[kind].description}</p>
            {result && <small>{unlocked ? 'Conquistada' : 'A conquistar'}</small>}
          </li>
        })}
      </ul>
      {result && !result.walletConnected && <p>Vincule a carteira que você usa para apoiar campanhas. <a href="/perfil/carteira">Conectar carteira</a></p>}
      {result?.badges.length ? <>
        <h3>Suas conquistas</h3>
        {!result.canIssue && <p>A emissão de NFT está indisponível neste ambiente.</p>}
        <ul className="profile-badge-list">
          {result.badges.map(badge => <li key={badge.campaign}>
            <BadgeArt kind={badge.kind} />
            <div>
              <strong>{badge.kind === 'support' ? badgeKinds.support.name : badge.title}</strong>
              {badge.kind === 'support' && <p>{badge.title}</p>}
              {badge.rank !== null && <p>{badge.rank}º lugar no ranking</p>}
              <p>{badge.confirmed ? 'NFT emitido na Cardano' : badge.txHash ? 'Emissão aguardando confirmação' : 'NFT ainda não emitido'}</p>
              {badge.txHash && <p><a href={explorerTx(state.blockchain.network, badge.txHash)} target="_blank" rel="noreferrer">Ver transação</a></p>}
              {!badge.confirmed && result.canIssue && (result.walletConnected || badge.txHash) &&
                <button type="button" className="button primary" disabled={busy} onClick={() => void claim(badge)}>
                  {badge.txHash ? 'Verificar emissão' : 'Emitir NFT'}
                </button>}
            </div>
          </li>)}
        </ul>
      </> : null}
    </section>
    <BadgeInbox />
  </>
}
