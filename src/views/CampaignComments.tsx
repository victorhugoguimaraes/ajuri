import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../backend/client'
import { refreshBadgeNotifications } from '../backend/BadgeNotificationsContext'
import { useBackend } from '../backend/BackendContext'
import { CommentLoginLink } from '../navigation'
import { Avatar } from '../ui/Avatar'
import type { ExampleComment } from '../domain/exampleProjects'

type Comment = { id: number; body: string; createdAt: string; author: { name: string; nickname?: string; avatar?: string } }
type Page = { items: Comment[]; next: number | null }
const formatDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

function mergeComments(current: Comment[], incoming: Comment[]) {
  const byId = new Map(current.map(comment => [comment.id, comment]))
  for (const comment of incoming) byId.set(comment.id, comment)
  return [...byId.values()].sort((a, b) => b.id - a.id)
}

export function CampaignComments({ campaign, exampleComments }: { campaign: string; exampleComments?: ExampleComment[] }) {
  const { state } = useBackend()
  const [page, setPage] = useState<Page>()
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const route = `/campaigns/${encodeURIComponent(campaign)}/comments`

  useEffect(() => {
    let active = true
    void api<Page>(route).then(result => { if (active) setPage(current => current ?? result) })
      .catch(() => { if (active) setError('Não foi possível carregar os comentários.') })
    return () => { active = false }
  }, [route])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !body.trim()) return
    setBusy(true)
    setError('')
    try {
      const latest = await api<Page>(route, { body })
      setPage(current => {
        const newestLoaded = current?.items[0]
        const oldestLatest = latest.items.at(-1)
        if (!current || !newestLoaded || !oldestLatest) return latest
        return {
          items: mergeComments(current.items, latest.items),
          // If newer posts filled the first page, keep paging from it to fetch the gap.
          next: oldestLatest.id <= newestLoaded.id ? current.next : latest.next,
        }
      })
      setBody('')
      refreshBadgeNotifications()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível publicar o comentário.')
    } finally { setBusy(false) }
  }

  async function loadMore() {
    if (busy || !page?.next) return
    setBusy(true)
    setError('')
    try {
      const older = await api<Page>(`${route}?before=${page.next}`)
      setPage(current => ({ items: mergeComments(current?.items ?? [], older.items), next: older.next }))
    } catch { setError('Não foi possível carregar mais comentários.') }
    finally { setBusy(false) }
  }

  return <section className="campaign-community" aria-labelledby="campaign-comments">
    <h2 id="campaign-comments">Comentários</h2>
    {state.account ? <form className="account-form" onSubmit={submit}>
      <label>Escreva um comentário<textarea rows={3} maxLength={1000} required value={body} onChange={event => setBody(event.target.value)} /></label>
      <button className="button primary" disabled={busy || !body.trim()}>{busy ? 'Aguarde…' : 'Publicar comentário'}</button>
    </form> : <p><CommentLoginLink campaign={campaign} /> para participar da conversa.</p>}
    {error && <p role="alert">{error}</p>}
    {page?.items.length === 0 && <p>Ainda não há comentários de visitantes.</p>}
    {!!page?.items.length && <ul className="campaign-comment-list">
      {page.items.map(({ id, author, body, createdAt }) => {
        const displayName = author.nickname || author.name
        return <li className="campaign-comment" key={id}>
          <Avatar name={displayName} avatar={author.avatar} className="campaign-comment-avatar" />
          <div className="campaign-comment-content">
            <div className="campaign-comment-byline">
              <strong>{displayName}</strong>
              <time dateTime={createdAt}>{formatDate.format(new Date(createdAt))}</time>
            </div>
            <p>{body}</p>
          </div>
        </li>
      })}
    </ul>}
    {page?.next && <button className="button secondary" disabled={busy} onClick={() => void loadMore()}>Mais comentários</button>}
    {!!exampleComments?.length && <div className="campaign-comment-examples">
      <h3>Comentários ilustrativos</h3>
      <ul className="campaign-comment-list">
        {exampleComments.map(({ name, role, body }) => <li className="campaign-comment" key={name}>
          <Avatar name={name} className="campaign-comment-avatar" />
          <div className="campaign-comment-content">
            <div className="campaign-comment-byline"><strong>{name}</strong><small>{role}</small></div>
            <p>{body}</p>
          </div>
        </li>)}
      </ul>
    </div>}
  </section>
}
