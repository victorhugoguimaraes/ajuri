import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { initialContributions, libraryCampaignGoal, presentationMemberCount, proposals } from '../src/domain/mockData'
import type { AppSnapshot, AuditEvent } from '../src/domain/api'
import { campaignCategories, type CampaignCategory, type CreatedCampaign } from '../src/domain/campaigns'

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`
}
export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }
export function text(value: unknown, name: string, max = 200) { if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new ApiError(400, `${name} inválido`); return value.trim() }
export function cents(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value) && value <= 10000000) {
    const scaled = value * 100
    const rounded = Math.round(scaled)
    if (rounded >= 1 && Math.abs(scaled - rounded) <= .00001) return rounded
  }
  throw new ApiError(400, 'Informe um valor positivo com até duas casas decimais')
}
export const date = () => new Date().toISOString()
const campaignColumns = "id,title,place,category,description,goal_cents/100.0 AS goal,status,vault_version AS vaultVersion,CASE WHEN photo IS NOT NULL THEN '/api/campaigns/'||id||'/photo' END AS image"
type CampaignRow = Omit<CreatedCampaign, 'image'> & { image: string | null }
function campaignResult({ image, ...campaign }: CampaignRow): CreatedCampaign {
  return image ? { ...campaign, image } : campaign
}
export class Store {
  db: Database
  constructor(path: string) {
    this.db = new Database(path, { create: true }); this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
    this.db.exec(`CREATE TABLE IF NOT EXISTS contributions(id INTEGER PRIMARY KEY, label TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0), status TEXT NOT NULL, date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS proposals(id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, cents INTEGER NOT NULL, status TEXT NOT NULL, base_votes INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 24);
CREATE TABLE IF NOT EXISTS votes(proposal_id INTEGER NOT NULL REFERENCES proposals(id), voter TEXT NOT NULL, PRIMARY KEY(proposal_id,voter));
CREATE TABLE IF NOT EXISTS expenses(id INTEGER PRIMARY KEY, description TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0), date TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events(sequence INTEGER PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL, record_hash TEXT NOT NULL, previous_hash TEXT NOT NULL, event_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, tx_hash TEXT);
CREATE INDEX IF NOT EXISTS events_unpublished ON events(sequence) WHERE coalesce(tx_hash,'')='';
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS account_profiles(username TEXT PRIMARY KEY, nickname TEXT, avatar BLOB, avatar_version TEXT);
CREATE TABLE IF NOT EXISTS campaign_comments(id INTEGER PRIMARY KEY, campaign TEXT NOT NULL, username TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS campaign_comments_campaign ON campaign_comments(campaign,id);
CREATE INDEX IF NOT EXISTS campaign_comments_author ON campaign_comments(campaign,username,id);
CREATE INDEX IF NOT EXISTS campaign_comments_username ON campaign_comments(username);
CREATE TABLE IF NOT EXISTS donor_badges(
  campaign TEXT NOT NULL, network TEXT NOT NULL, supporter TEXT NOT NULL, title TEXT NOT NULL,
  claimed_by TEXT, unit TEXT, tx_hash TEXT, signed_tx TEXT, expires_at INTEGER, mint_input TEXT, confirmed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(campaign,network)
);
CREATE UNIQUE INDEX IF NOT EXISTS donor_badges_input ON donor_badges(network,mint_input);
CREATE TABLE IF NOT EXISTS badge_wallet_accounts(
  network TEXT NOT NULL, supporter TEXT NOT NULL, username TEXT NOT NULL,
  PRIMARY KEY(network,supporter)
);
CREATE INDEX IF NOT EXISTS badge_wallet_username ON badge_wallet_accounts(network,username);
CREATE TABLE IF NOT EXISTS created_campaigns(id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES accounts(id), title TEXT NOT NULL, place TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, goal_cents INTEGER NOT NULL CHECK(goal_cents > 0));
CREATE TABLE IF NOT EXISTS campaign_participants(campaign_id TEXT NOT NULL REFERENCES created_campaigns(id),account_id INTEGER NOT NULL REFERENCES accounts(id),wallet_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(campaign_id,account_id),UNIQUE(campaign_id,wallet_hash));
CREATE INDEX IF NOT EXISTS created_campaigns_owner ON created_campaigns(owner_id);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER NOT NULL, wallet TEXT);
CREATE TABLE IF NOT EXISTS challenges(token TEXT PRIMARY KEY REFERENCES sessions(token) ON DELETE CASCADE, message TEXT NOT NULL, address TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS vault_logins(token TEXT PRIMARY KEY, address TEXT NOT NULL, message TEXT, expires INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'Eventos de auditoria não podem ser removidos'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_edit BEFORE UPDATE OF sequence,kind,payload,record_hash,previous_hash,event_hash,created_at ON events BEGIN SELECT RAISE(ABORT,'Eventos de auditoria são imutáveis'); END;
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, sequence INTEGER NOT NULL REFERENCES events(sequence), status TEXT NOT NULL, tx_hash TEXT NOT NULL, unsigned_tx TEXT NOT NULL, expires INTEGER NOT NULL, event_hash TEXT NOT NULL, owner TEXT NOT NULL);`)
    const badgeColumns = new Set((this.db.query('PRAGMA table_info(donor_badges)').all() as {name:string}[]).map(column => column.name))
    for (const [column, definition] of [
      ['kind', "TEXT NOT NULL DEFAULT 'support'"], ['earned_at', 'TEXT'], ['released_at', 'TEXT'], ['seen_at', 'TEXT'],
      ['rank', 'INTEGER'], ['scope', "TEXT NOT NULL DEFAULT ''"],
    ]) {
      if (!badgeColumns.has(column)) this.db.exec(`ALTER TABLE donor_badges ADD COLUMN ${column} ${definition}`)
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS donor_badges_account ON donor_badges(network,claimed_by,earned_at)')
    this.db.exec("CREATE INDEX IF NOT EXISTS donor_badges_release ON donor_badges(network,released_at) WHERE kind='support'")
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS donor_badges_achievement ON donor_badges(network,claimed_by,kind,scope) WHERE kind<>'support'")
    if (!(this.db.query('PRAGMA table_info(jobs)').all() as {name:string}[]).some(column => column.name === 'kind')) {
      this.db.exec("ALTER TABLE jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'event' CHECK(kind IN ('event', 'reference'))")
    }
    if (!(this.db.query('PRAGMA table_info(sessions)').all() as {name:string}[]).some(c=>c.name==='mode')) this.db.exec("ALTER TABLE sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'extension'")
    if (!(this.db.query('PRAGMA table_info(sessions)').all() as {name:string}[]).some(c=>c.name==='account_id')) this.db.exec('ALTER TABLE sessions ADD COLUMN account_id INTEGER REFERENCES accounts(id)')
    if (!(this.db.query('PRAGMA table_info(vault_logins)').all() as {name:string}[]).some(c=>c.name==='account_token')) this.db.exec('ALTER TABLE vault_logins ADD COLUMN account_token TEXT REFERENCES sessions(token) ON DELETE CASCADE')
    const existingColumns = new Set((this.db.query('PRAGMA table_info(created_campaigns)').all() as {name:string}[]).map(c => c.name))
    for (const [column, definition] of [
      ['status', "TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active'))"],
      ['organizer_address', 'TEXT'], ['community_address', 'TEXT'], ['vault_network', 'TEXT'],
      ['photo', 'BLOB'],
      ['vault_version', 'INTEGER NOT NULL DEFAULT 1'],
    ]) {
      if (!existingColumns.has(column)) this.db.exec(`ALTER TABLE created_campaigns ADD COLUMN ${column} ${definition}`)
    }
    this.db.exec("CREATE INDEX IF NOT EXISTS created_campaigns_active ON created_campaigns(status) WHERE status='active'")
    if (!this.get('initialized')) this.db.transaction(() => {
      for (const c of initialContributions) this.db.run('INSERT INTO contributions VALUES(?,?,?,?,?)', [c.id,c.label,Math.round(c.amount*100),c.status,c.date])
      for (const p of proposals) this.db.run('INSERT INTO proposals VALUES(?,?,?,?,?,?,?)', [p.id,p.title,p.description,Math.round(p.amount*100),p.status,p.votes,p.total])
      for (const [i, description, amount] of [[1,'Estantes e pintura',42000],[2,'Acervo inicial',50000],[3,'Materiais para oficinas',20000]] as const) this.db.run('INSERT INTO expenses VALUES(?,?,?,?)',[i,description,amount,date()])
      this.event('campaign-created', { campaignId:'aurora-biblioteca', title:'Biblioteca de bairro para todo mundo', goalCents:libraryCampaignGoal * 100, dataset:'presentation-seed', contributions:initialContributions, proposals, expensesCents:112000 })
      this.set('initialized','1')
    })()
  }
  get(key: string) { return (this.db.query('SELECT value FROM settings WHERE key=?').get(key) as { value: string } | null)?.value }
  set(key: string,value: string) { this.db.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',[key,value]) }
  event(kind: string, record: unknown) {
    const previous = this.db.query('SELECT sequence,event_hash FROM events ORDER BY sequence DESC LIMIT 1').get() as { sequence:number; event_hash:string } | null
    const sequence = previous ? previous.sequence + 1 : 0, previousHash = previous?.event_hash || '0'.repeat(64)
    const payload = canonical({ campaignId:'aurora-biblioteca', previousHash, record }), recordHash = sha256(payload)
    const eventHash = sha256(JSON.stringify(['ajuri:audit:v1','aurora-biblioteca',sequence,kind,recordHash]))
    this.db.run('INSERT INTO events VALUES(?,?,?,?,?,?,?,NULL)',[sequence,kind,payload,recordHash,previousHash,eventHash,date()])
  }
  events(): AuditEvent[] { return this.db.query('SELECT sequence,kind,payload,record_hash AS recordHash,previous_hash AS previousHash,event_hash AS eventHash,created_at AS createdAt,tx_hash AS txHash FROM events ORDER BY sequence').all() as AuditEvent[] }
  nextUnpublishedEvent() {
    return this.db.query<{ sequence: number; eventHash: string }, []>(
      "SELECT sequence,event_hash AS eventHash FROM events WHERE coalesce(tx_hash,'')='' ORDER BY sequence LIMIT 1",
    ).get()
  }
  eventHashAt(sequence: number) {
    return this.db.query<{ hash: string }, [number]>('SELECT event_hash AS hash FROM events WHERE sequence=?').get(sequence)?.hash
  }
  createdCampaigns(owner?: number | null) {
    return (owner === undefined
      ? this.db.query(`SELECT ${campaignColumns} FROM created_campaigns WHERE status='active' ORDER BY rowid DESC`).all()
      : this.db.query(`SELECT ${campaignColumns} FROM created_campaigns WHERE owner_id IS ? ORDER BY rowid DESC`).all(owner)
    ).map(row => campaignResult(row as CampaignRow))
  }
  createdCampaign(id: string) {
    const row = this.db.query(`SELECT ${campaignColumns} FROM created_campaigns WHERE id=?`)
      .get(id) as CampaignRow | null
    return row ? campaignResult(row) : null
  }
  campaignPhoto(id: string) {
    return (this.db.query('SELECT photo FROM created_campaigns WHERE id=?').get(id) as {photo: Uint8Array | null} | null)?.photo
  }
  campaignVaultSettings(id: string) {
    return this.db.query('SELECT owner_id AS owner, status, organizer_address AS organizer, community_address AS community, vault_network AS network, vault_version AS version FROM created_campaigns WHERE id=?')
      .get(id) as { owner: number | null; status: CreatedCampaign['status']; organizer: string | null; community: string | null; network: string | null; version: 1 | 2 } | null
  }
  joinCampaign(campaignId: string, accountId: number, walletHash: string) {
    const existing = this.db.query<{ wallet_hash: string }, [string, number]>(
      'SELECT wallet_hash FROM campaign_participants WHERE campaign_id=? AND account_id=?',
    ).get(campaignId, accountId)
    if (existing && existing.wallet_hash !== walletHash) throw new ApiError(409, 'Esta conta já participa com outra carteira')
    try {
      this.db.run('INSERT INTO campaign_participants(campaign_id,account_id,wallet_hash) VALUES(?,?,?) ON CONFLICT(campaign_id,account_id) DO NOTHING',
        [campaignId, accountId, walletHash])
    } catch {
      throw new ApiError(409, 'Esta carteira já pertence a outro participante da campanha')
    }
  }
  campaignParticipants(campaignId: string) {
    return this.db.query<{ account: string; wallet: string; history: number; active: number }, [string]>(`
      SELECT a.username AS account,p.wallet_hash AS wallet,p.active AS active,
        EXISTS(SELECT 1 FROM campaign_comments c WHERE c.username=a.username) AS history
      FROM campaign_participants p JOIN accounts a ON a.id=p.account_id WHERE p.campaign_id=?`,
    ).all(campaignId)
  }
  configureCampaignVault(id: string, owner: number | null, organizer: string, community: string, network: string) {
    const result = this.db.run("UPDATE created_campaigns SET organizer_address=?,community_address=?,vault_network=? WHERE id=? AND owner_id IS ? AND status='draft' AND organizer_address IS NULL",
      [organizer, community, network, id, owner])
    if (!result.changes) {
      const existing = this.campaignVaultSettings(id)
      if (!existing || existing.owner !== owner || existing.organizer !== organizer || existing.community !== community || existing.network !== network) {
        throw new ApiError(409, 'As carteiras deste cofre já foram definidas.')
      }
    }
  }
  configureExpenseVault(id: string, owner: number | null, organizer: string, network: string) {
    const result = this.db.run("UPDATE created_campaigns SET organizer_address=?,vault_network=? WHERE id=? AND owner_id IS ? AND vault_version=2 AND status='draft' AND organizer_address IS NULL",
      [organizer, network, id, owner])
    if (!result.changes) {
      const existing = this.campaignVaultSettings(id)
      if (!existing || existing.owner !== owner || existing.version !== 2 || existing.organizer !== organizer || existing.network !== network) {
        throw new ApiError(409, 'A carteira deste cofre já foi definida.')
      }
    }
  }
  replaceExpenseVaultOrganizer(id: string, owner: number | null, previous: string, organizer: string, network: string) {
    const result = this.db.run(`UPDATE created_campaigns SET organizer_address=?,vault_network=?
      WHERE id=? AND owner_id IS ? AND vault_version=2 AND status='draft' AND organizer_address=? AND vault_network=?`,
      [organizer, network, id, owner, previous, network])
    if (!result.changes) throw new ApiError(409, 'A configuração do cofre mudou. Atualize a página.')
  }
  clearExpenseVaultOrganizer(id: string, owner: number | null, previous: string) {
    const result = this.db.run(`UPDATE created_campaigns SET organizer_address=NULL,vault_network=NULL
      WHERE id=? AND owner_id IS ? AND vault_version=2 AND status='draft' AND organizer_address=?`,
      [id, owner, previous])
    if (!result.changes) throw new ApiError(409, 'A configuração do cofre mudou. Atualize a página.')
  }
  activateCampaign(id: string) {
    this.db.run("UPDATE created_campaigns SET status='active' WHERE id=? AND status='draft' AND organizer_address IS NOT NULL", [id])
  }
  pendingCampaignActivations(network: string) {
    return this.db.query(`SELECT campaign.id FROM created_campaigns AS campaign
      JOIN settings ON settings.key = 'vault-v2-' || campaign.vault_network || '-' || campaign.id
      WHERE campaign.status='draft' AND campaign.vault_version=1 AND campaign.vault_network=? AND json_extract(settings.value, '$.pending.action')='reference'`)
      .all(network) as { id: string }[]
  }
  pendingCampaignReleases(network: string) {
    return this.db.query<{ id: string }, [string]>(`
      SELECT campaign.id FROM created_campaigns AS campaign
      JOIN settings ON settings.key = 'vault-v2-' || campaign.vault_network || '-' || campaign.id
      WHERE campaign.status='active' AND campaign.vault_version=1 AND campaign.vault_network=? AND json_extract(settings.value, '$.pending.action')='release'
    `).all(network)
  }
  pendingExpenseVaults(network: string) {
    return this.db.query<{ id: string }, [string]>(`
      SELECT campaign.id FROM created_campaigns AS campaign
      JOIN settings ON settings.key = 'expense-vault-v1-' || campaign.vault_network || '-' || campaign.id
      WHERE campaign.vault_version=2 AND campaign.vault_network=? AND json_extract(settings.value, '$.pending.id') IS NOT NULL
    `).all(network)
  }
  createCampaign(body: Record<string, unknown>, owner: number | null, photo: Uint8Array | null = null) {
    const id = text(body.id, 'Identificador', 36)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new ApiError(400, 'Identificador da campanha inválido.')
    const title = text(body.title, 'Nome da campanha', 100)
    const place = text(body.place, 'Local', 100)
    const description = text(body.description, 'Descrição', 2000)
    const category = body.category as CampaignCategory
    if (!campaignCategories.includes(category)) throw new ApiError(400, 'Selecione o tema da campanha.')
    const goal = cents(body.goal)
    const result = this.db.run('INSERT INTO created_campaigns(id,owner_id,title,place,category,description,goal_cents,photo,vault_version) VALUES(?,?,?,?,?,?,?,?,2) ON CONFLICT(id) DO NOTHING',
      [id, owner, title, place, category, description, goal, photo])
    if (!result.changes && !this.db.query('SELECT 1 FROM created_campaigns WHERE id=? AND owner_id IS ? AND title=? AND place=? AND category=? AND description=? AND goal_cents=? AND photo IS ?')
      .get(id, owner, title, place, category, description, goal, photo)) {
      throw new ApiError(409, 'Já existe uma campanha com este identificador.')
    }
    return this.createdCampaign(id)!
  }
  snapshot(voter: string): Pick<AppSnapshot, 'campaign' | 'contributions' | 'proposals' | 'expenses' | 'events' | 'votes'> {
    return {
      campaign: { id: 'aurora-biblioteca', title: 'Biblioteca de bairro para todo mundo', goal: libraryCampaignGoal },
      contributions: this.db.query<AppSnapshot['contributions'][number], []>(
        'SELECT id,label,cents/100.0 AS amount,status,date FROM contributions',
      ).all(),
      proposals: this.db.query<AppSnapshot['proposals'][number], []>(`
        SELECT id,title,description,cents/100.0 AS amount,status,
          base_votes+(SELECT COUNT(*) FROM votes WHERE proposal_id=proposals.id) AS votes,total
        FROM proposals
      `).all(),
      expenses: this.db.query<AppSnapshot['expenses'][number], []>(
        'SELECT id,description,cents/100.0 AS amount,date FROM expenses',
      ).all(),
      events: this.events(),
      votes: this.db.query<{ id: number }, [string]>(
        'SELECT proposal_id AS id FROM votes WHERE voter=?',
      ).all(voter).map(vote => vote.id),
    }
  }
  mutate(kind: string, body: Record<string,unknown>, actor: string) {
    return this.db.transaction(() => {
      if (kind === 'contribution') {
        const label=text(body.label,'Identificação',80), amount=cents(body.amount)
        const result=this.db.run('INSERT INTO contributions(label,cents,status,date) VALUES(?,?,?,?)',[label,amount,'pending',date()])
        this.event('contribution-recorded',{ id:Number(result.lastInsertRowid),label,cents:amount,actor })
      } else if (kind === 'confirm') {
        const item=this.db.query('SELECT * FROM contributions WHERE id=?').get(Number(body.id)) as Record<string,unknown> | null
        if (!item) throw new ApiError(404,'Contribuição não encontrada')
        if (item.status !== 'pending') throw new ApiError(409,'Apenas contribuições pendentes podem ser confirmadas')
        this.db.run('UPDATE contributions SET status=?,date=? WHERE id=?',['confirmed',date(),Number(body.id)])
        this.event('contribution-confirmed',{ id:item.id,cents:item.cents,actor })
      } else if (kind === 'expense') {
        const description=text(body.description,'Descrição'), amount=cents(body.amount)
        const result=this.db.run('INSERT INTO expenses(description,cents,date) VALUES(?,?,?)',[description,amount,date()]); this.event('expense-published',{id:Number(result.lastInsertRowid),description,cents:amount,actor})
      } else if (kind === 'proposal') {
        const title=text(body.title,'Título',100),description=text(body.description,'Descrição',2000),amount=cents(body.amount)
        const result=this.db.run('INSERT INTO proposals(title,description,cents,status,total) VALUES(?,?,?,?,?)',[title,description,amount,'Aberta',presentationMemberCount]);this.event('proposal-created',{id:Number(result.lastInsertRowid),title,description,cents:amount,total:presentationMemberCount,actor})
      } else if (kind === 'vote' || kind === 'close-proposal') {
        const proposal=this.db.query('SELECT * FROM proposals WHERE id=?').get(Number(body.id)) as { id:number;status:string;base_votes:number;total:number } | null
        if (!proposal) throw new ApiError(404,'Proposta não encontrada')
        if (proposal.status !== 'Aberta') throw new ApiError(409,'Esta proposta não está aberta')
        const count=(this.db.query('SELECT COUNT(*) AS n FROM votes WHERE proposal_id=?').get(proposal.id) as {n:number}).n
        if (kind === 'vote') {
          if (this.db.query('SELECT 1 FROM votes WHERE proposal_id=? AND voter=?').get(proposal.id,actor)) throw new ApiError(409,'Você já participou desta votação')
          if (count+proposal.base_votes >= proposal.total) throw new ApiError(409,'Todas as participações já foram registradas')
          this.db.run('INSERT INTO votes VALUES(?,?)',[proposal.id,actor]);this.event('vote-cast',{proposalId:proposal.id,voterHash:sha256(actor)})
        } else {
          const status=(count+proposal.base_votes)>=Math.ceil(proposal.total/2)?'Aprovada':'Encerrada'
          this.db.run('UPDATE proposals SET status=? WHERE id=?',[status,proposal.id]);this.event('proposal-result',{proposalId:proposal.id,status,votes:count+proposal.base_votes,total:proposal.total,rule:'apoios favoráveis; quórum de 50%',actor})
        }
      } else throw new ApiError(404,'Operação não encontrada')
    })()
  }
}
