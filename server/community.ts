import type { Account } from '../src/domain/api'
import { demoAdministrator } from '../src/domain/admin'
import { ApiError, date, text, type Store } from './store'

type Profile = { nickname: string | null; version: string | null }

function profileDetails(username: string, profile?: Profile | null) {
  return {
    ...(profile?.nickname ? { nickname: profile.nickname } : {}),
    ...(profile?.version ? { avatar: `/api/profiles/${encodeURIComponent(username)}/avatar?v=${profile.version}` } : {}),
  }
}

export function readProfile(store: Store, username: string) {
  return profileDetails(username, store.db.query<Profile, [string]>(
    'SELECT nickname, avatar_version AS version FROM account_profiles WHERE username=?',
  ).get(username))
}

export function saveProfile(store: Store, account: Account, id: number | null, name: string, nickname: string | undefined, avatar: Buffer | null, remove: boolean) {
  store.db.transaction(() => {
    if (id === null) store.set('admin-profile-name', name)
    else store.db.run('UPDATE accounts SET name=? WHERE id=?', [name, id])
    store.db.run('INSERT OR IGNORE INTO account_profiles(username) VALUES(?)', [account.username])
    if (nickname !== undefined) store.db.run('UPDATE account_profiles SET nickname=? WHERE username=?', [nickname || null, account.username])
    if (avatar || remove) {
      store.db.run('UPDATE account_profiles SET avatar=?, avatar_version=? WHERE username=?', [
        avatar, avatar ? crypto.randomUUID() : null, account.username,
      ])
    }
  })()
}

type CommentRow = Profile & { id: number; username: string; body: string; createdAt: string; name: string }

export function comments(store: Store, campaign: string, before: number) {
  const rows = store.db.query<CommentRow, [string, string, string, number]>(`
    SELECT c.id, c.username, c.body, c.created_at AS createdAt,
           COALESCE(a.name, CASE WHEN c.username = ? THEN ? ELSE c.username END) AS name,
           p.nickname, p.avatar_version AS version
    FROM campaign_comments c
    LEFT JOIN accounts a ON a.username=c.username
    LEFT JOIN account_profiles p ON p.username=c.username
    WHERE c.campaign=? AND c.id<? ORDER BY c.id DESC LIMIT 21
  `).all(demoAdministrator.username, store.get('admin-profile-name') ?? demoAdministrator.name, campaign, before)
  return {
    items: rows.slice(0, 20).map(({ id, username, body, createdAt, name, ...profile }) => ({
      id, body, createdAt, author: { name, ...profileDetails(username, profile) },
    })),
    next: rows.length > 20 ? rows[19].id : null,
  }
}

export function addComment(store: Store, campaign: string, username: string, value: unknown) {
  const body = text(value, 'Comentário', 1000)
  store.db.transaction(() => {
    const previous = store.db.query<{ createdAt: string }, [string, string]>(
      'SELECT created_at AS createdAt FROM campaign_comments WHERE campaign=? AND username=? ORDER BY id DESC LIMIT 1',
    ).get(campaign, username)
    if (previous && Date.now() - Date.parse(previous.createdAt) < 5000) {
      throw new ApiError(429, 'Aguarde alguns segundos antes de comentar novamente.')
    }
    store.db.run('INSERT INTO campaign_comments(campaign,username,body,created_at) VALUES(?,?,?,?)', [campaign, username, body, date()])
  })()
}
