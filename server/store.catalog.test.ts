import { expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from './store'

test('o catálogo usa o índice de ativas e ordena por rowid decrescente', () => {
  const store = new Store(':memory:')
  try {
    store.db.exec(`
      INSERT INTO accounts(id,username,name,password_hash) VALUES(1,'fixture','Fixture','fixture');
      WITH RECURSIVE fixture(n) AS (
        VALUES(1) UNION ALL SELECT n+1 FROM fixture WHERE n<5000
      )
      INSERT INTO created_campaigns(id,owner_id,title,place,category,description,goal_cents,status)
      SELECT 'camp-'||(5001-n), CASE WHEN n<=2 THEN 1 END, 'Campanha', 'Lugar', 'Categoria', 'Descrição',
        100, CASE WHEN n%100=0 THEN 'active' ELSE 'draft' END
      FROM fixture;
    `)

    const plan = store.db.query<{ detail: string }, []>(`
      EXPLAIN QUERY PLAN
      SELECT id,title,place,category,description,goal_cents/100.0 AS goal,status,
        CASE WHEN photo IS NOT NULL THEN '/api/campaigns/'||id||'/photo' END AS image
      FROM created_campaigns WHERE status='active' ORDER BY rowid DESC
    `).all().map(row => row.detail).join('\n')
    expect(plan).toContain('USING INDEX created_campaigns_active')
    expect(plan).not.toContain('USE TEMP B-TREE')

    const catalog = store.createdCampaigns()
    expect(catalog.map(campaign => campaign.id)).toEqual(
      Array.from({ length: 50 }, (_, i) => `camp-${1 + 100 * i}`),
    )
    expect(catalog.every(campaign => campaign.status === 'active')).toBe(true)
    expect(store.createdCampaigns(1).map(({ id, status }) => ({ id, status }))).toEqual([
      { id: 'camp-4999', status: 'draft' },
      { id: 'camp-5000', status: 'draft' },
    ])
  } finally {
    store.db.close()
  }
})

test('migra campanhas sem status e instala o índice de forma idempotente', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ajuri-catalog-'))
  const path = join(folder, 'legacy.sqlite')
  try {
    const legacy = new Database(path)
    try {
      legacy.exec(`
        CREATE TABLE created_campaigns(
          id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES accounts(id),
          title TEXT NOT NULL, place TEXT NOT NULL, category TEXT NOT NULL,
          description TEXT NOT NULL, goal_cents INTEGER NOT NULL CHECK(goal_cents>0)
        );
        INSERT INTO created_campaigns VALUES('legacy',NULL,'Campanha','Lugar','Categoria','Descrição',100);
      `)
    } finally {
      legacy.close()
    }

    const migrated = new Store(path)
    try {
      expect(migrated.createdCampaigns()).toEqual([])
      expect(migrated.createdCampaigns(null).map(({ id, status }) => ({ id, status }))).toEqual([
        { id: 'legacy', status: 'draft' },
      ])
      migrated.db.run("UPDATE created_campaigns SET status='active' WHERE id='legacy'")
    } finally {
      migrated.db.close()
    }

    const reopened = new Store(path)
    try {
      const indexes = reopened.db.query<{ name: string; partial: number }, []>(
        "PRAGMA index_list('created_campaigns')",
      ).all()
      expect(indexes.filter(index => index.name === 'created_campaigns_active').map(index => index.partial))
        .toEqual([1])
      expect(reopened.createdCampaigns().map(({ id, status }) => ({ id, status }))).toEqual([
        { id: 'legacy', status: 'active' },
      ])
    } finally {
      reopened.db.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
