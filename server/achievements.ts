import { badgeKinds, type BadgeKind, type BadgeNotifications } from '../src/domain/badges'
import { date, type Store } from './store'

export function linkBadgeWallet(store: Store, network: string, username: string, supporter: string) {
  // An already claimed legacy badge takes precedence over a new account pairing.
  const prior = store.db.query<{ claimed_by: string }, [string, string]>(
    "SELECT claimed_by FROM donor_badges WHERE network=? AND supporter=? AND kind='support' AND claimed_by IS NOT NULL ORDER BY rowid LIMIT 1",
  ).get(network, supporter)
  store.db.run('INSERT OR IGNORE INTO badge_wallet_accounts(network,supporter,username) VALUES(?,?,?)',
    [network, supporter, prior?.claimed_by ?? username])
}

export function badgeWalletOwner(store: Store, network: string, supporter: string) {
  return store.db.query<{ username: string }, [string, string]>(
    'SELECT username FROM badge_wallet_accounts WHERE network=? AND supporter=?',
  ).get(network, supporter)?.username
}

export function updateAchievements(store: Store, network: string, username: string, now = date()) {
  function award(kind: Exclude<BadgeKind, 'support'>, scope = '', rank: number | null = null) {
    const key = 'conquista-' + crypto.randomUUID()
    const title = scope ? `${badgeKinds[kind].name} · ${scope.slice(5)}/${scope.slice(0, 4)}` : badgeKinds[kind].name
    store.db.run(`
      INSERT OR IGNORE INTO donor_badges(campaign,network,supporter,title,claimed_by,kind,earned_at,rank,scope)
      VALUES(?,?,'',?,?,?,?,?,?)
    `, [key, network, title, username, kind, now, rank, scope])
  }

  store.db.transaction(() => {
    store.db.run(`
      UPDATE donor_badges SET claimed_by=?, earned_at=COALESCE(earned_at,?)
      WHERE network=? AND kind='support' AND claimed_by IS NULL AND supporter IN (
        SELECT supporter FROM badge_wallet_accounts WHERE network=? AND username=?
      )
    `, [username, now, network, network, username])

    if (store.db.query('SELECT 1 FROM campaign_comments WHERE username=? LIMIT 1').get(username)) {
      award('first_comment')
    }
    const count = store.db.query<{ total: number }, [string, string]>(
      "SELECT COUNT(*) AS total FROM donor_badges WHERE network=? AND claimed_by=? AND kind='support'",
    ).get(network, username)?.total ?? 0
    if (count >= 3) award('three_campaigns')

    // Completed months are immutable because release timestamps are assigned on confirmation.
    // Ranking is by wallet. The current vault releases the same amount for each campaign.
    const rankings = store.db.query<{ month: string; rank: number }, [string, string, string, string]>(`
      WITH totals AS (
        SELECT supporter, substr(released_at,1,7) AS month, count(*) AS supports, max(released_at) AS last_release
        FROM donor_badges
        WHERE network=? AND kind='support' AND released_at < ?
        GROUP BY supporter, month
      ), ranked AS (
        SELECT supporter, month, row_number() OVER (
          PARTITION BY month ORDER BY supports DESC, last_release ASC, supporter ASC
        ) AS rank
        FROM totals
      )
      SELECT ranked.month, min(ranked.rank) AS rank
      FROM ranked JOIN badge_wallet_accounts wallet ON wallet.supporter=ranked.supporter
      WHERE wallet.network=? AND wallet.username=? AND ranked.rank<=3
      GROUP BY ranked.month
    `).all(network, now.slice(0, 7), network, username)
    for (const { month, rank } of rankings) award('top_three', month, rank)
  })()
}

export function badgeNotifications(store: Store, network: string, username: string): BadgeNotifications {
  const items = store.db.query<{ campaign: string; kind: BadgeKind; title: string; rank: number | null; seen_at: string | null }, [string, string]>(`
    SELECT campaign,kind,title,rank,seen_at FROM donor_badges
    WHERE network=? AND claimed_by=? ORDER BY seen_at IS NOT NULL, earned_at DESC, rowid DESC LIMIT 20
  `).all(network, username)
  const unread = store.db.query<{ total: number }, [string, string]>(`
    SELECT count(*) AS total FROM donor_badges WHERE network=? AND claimed_by=? AND seen_at IS NULL
  `).get(network, username)?.total ?? 0
  return { unread, items: items.map(row => ({ id: row.campaign, kind: row.kind, title: row.title, rank: row.rank, seen: row.seen_at !== null })) }
}

export function markBadgeNotificationsSeen(store: Store, network: string, username: string, ids: string[]) {
  const mark = store.db.query('UPDATE donor_badges SET seen_at=? WHERE network=? AND claimed_by=? AND campaign=? AND seen_at IS NULL')
  const seenAt = date()
  store.db.transaction(() => {
    for (const id of ids) mark.run(seenAt, network, username, id)
  })()
}
