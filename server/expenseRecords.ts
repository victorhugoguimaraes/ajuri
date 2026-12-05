import { createHash, randomUUID } from 'node:crypto'
import { ApiError, canonical, sha256, type Store } from './store'
import { paymentAddress } from './walletInputs'
import { selectPanels, selectReplacement, type ExpenseCandidate, type ExpensePanels } from './expenseSelection'

type DocumentInput = { bytes: Uint8Array; mime: string }
export type CreateExpenseInput = {
  description: string
  amountLovelace: number
  amountCents?: number
  supplier: string
  budget?: Uint8Array
  mime?: string
  photo?: DocumentInput
}
export type ExpenseRecord = {
  id: string
  campaignId: string
  description: string
  amountLovelace: number
  amountCents: number | null
  supplier: string
  budgetHash: string
  hasBudget: number
  hasPhoto: number
  status: 'draft' | 'voting' | 'approved' | 'paid'
  paymentTxHash: string | null
  finalReceiptHash: string | null
  rejected: boolean
}

function documentHash({ bytes, mime }: DocumentInput) {
  if (!bytes.length || bytes.length > 5_000_000) throw new ApiError(400, 'Documento vazio ou acima de 5 MB')
  const pdf = mime === 'application/pdf' && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-'
  const png = mime === 'image/png' && bytes.length >= 8 && bytes.subarray(0, 8).every((value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index])
  const jpeg = mime === 'image/jpeg' && bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (!pdf && !png && !jpeg) throw new ApiError(400, 'Envie PDF, PNG ou JPEG válido')
  return createHash('sha256').update(bytes).digest('hex')
}

export class ExpenseRecords {
  constructor(private readonly store: Store) {
    store.db.exec(`CREATE TABLE IF NOT EXISTS campaign_expenses (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES created_campaigns(id),
      description TEXT NOT NULL,
      amount_lovelace INTEGER NOT NULL CHECK(amount_lovelace > 0),
      amount_cents INTEGER CHECK(amount_cents > 0),
      supplier TEXT NOT NULL,
      budget BLOB NOT NULL,
      budget_mime TEXT NOT NULL,
      budget_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('draft','voting','approved','paid')),
      payment_tx_hash TEXT,
      final_receipt BLOB,
      final_receipt_mime TEXT,
      final_receipt_hash TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS campaign_expenses_campaign ON campaign_expenses(campaign_id,created_at);`)
    const columns = (store.db.query('PRAGMA table_info(campaign_expenses)').all() as { name: string }[]).map(column => column.name)
    if (columns.includes('owner_id')) {
      store.db.exec('ALTER TABLE campaign_expenses DROP COLUMN owner_id')
    }
    if (!columns.includes('rejected')) {
      store.db.exec('ALTER TABLE campaign_expenses ADD COLUMN rejected INTEGER NOT NULL DEFAULT 0')
    }
    if (!columns.includes('amount_cents')) {
      store.db.exec('ALTER TABLE campaign_expenses ADD COLUMN amount_cents INTEGER CHECK(amount_cents > 0)')
    }
    store.db.exec(`CREATE TABLE IF NOT EXISTS campaign_expense_draws (
      expense_id TEXT PRIMARY KEY REFERENCES campaign_expenses(id),
      snapshot TEXT NOT NULL,
      next_block INTEGER NOT NULL,
      block_hash TEXT,
      first_panel TEXT,
      second_panel TEXT
    );`)
  }

  get(id: string): ExpenseRecord | null {
    return this.store.db.query<ExpenseRecord, [string]>(`SELECT id,campaign_id AS campaignId,description,
      amount_lovelace AS amountLovelace,amount_cents AS amountCents,supplier,budget_hash AS budgetHash,length(budget)>0 AS hasBudget,
      budget_mime IN ('image/jpeg','image/png') AS hasPhoto,status,
      payment_tx_hash AS paymentTxHash,final_receipt_hash AS finalReceiptHash,rejected
      FROM campaign_expenses WHERE id=?`).get(id)
  }

  list(campaignId: string): ExpenseRecord[] {
    return this.store.db.query<ExpenseRecord, [string]>(`SELECT id,campaign_id AS campaignId,description,
      amount_lovelace AS amountLovelace,amount_cents AS amountCents,supplier,budget_hash AS budgetHash,length(budget)>0 AS hasBudget,
      budget_mime IN ('image/jpeg','image/png') AS hasPhoto,status,
      payment_tx_hash AS paymentTxHash,final_receipt_hash AS finalReceiptHash,rejected
      FROM campaign_expenses WHERE campaign_id=? ORDER BY created_at DESC`).all(campaignId)
  }

  document(id: string, kind: 'budget' | 'receipt') {
    const columns = kind === 'budget' ? 'budget AS bytes,budget_mime AS mime' : 'final_receipt AS bytes,final_receipt_mime AS mime'
    return this.store.db.query<{ bytes: Uint8Array | null; mime: string | null }, [string]>(
      `SELECT ${columns} FROM campaign_expenses WHERE id=?`,
    ).get(id)
  }

  markVoting(id: string) {
    this.store.db.run("UPDATE campaign_expenses SET status='voting' WHERE id=? AND status='draft'", [id])
    return this.get(id)
  }
  markRejected(id: string) {
    this.store.db.run("UPDATE campaign_expenses SET rejected=1 WHERE id=? AND status='voting'", [id])
    return this.get(id)
  }

  saveDraw(id: string, candidates: ExpenseCandidate[], nextBlock: number) {
    const record = this.get(id)
    if (!record || record.status !== 'draft') throw new ApiError(409, 'Despesa indisponível para sorteio')
    this.store.db.run('INSERT INTO campaign_expense_draws(expense_id,snapshot,next_block) VALUES(?,?,?) ON CONFLICT(expense_id) DO NOTHING',
      [id, JSON.stringify(candidates), nextBlock])
    return this.draw(id)
  }

  draw(id: string) {
    const row = this.store.db.query<{ snapshot: string; next_block: number; block_hash: string | null; first_panel: string | null; second_panel: string | null }, [string]>(
      'SELECT snapshot,next_block,block_hash,first_panel,second_panel FROM campaign_expense_draws WHERE expense_id=?',
    ).get(id)
    return row ? { candidates: JSON.parse(row.snapshot) as ExpenseCandidate[], nextBlock: row.next_block,
      blockHash: row.block_hash, first: row.first_panel ? JSON.parse(row.first_panel) as string[] : null,
      second: row.second_panel ? JSON.parse(row.second_panel) as string[] : null } : null
  }

  confirmDraw(id: string, blockHash: string) {
    const previous = this.draw(id)
    const record = this.get(id)
    if (!previous || !record) throw new ApiError(409, 'Sorteio não encontrado')
    const supplier = paymentAddress(record.supplier).credential.hash.toString()
    if (previous.blockHash && previous.first && previous.second) {
      if (previous.blockHash !== blockHash) throw new ApiError(409, 'O sorteio já foi concluído com outro bloco')
      return { first: previous.first, second: previous.second }
    }
    let panels: ExpensePanels
    try { panels = selectPanels(previous.candidates.filter(candidate => candidate.wallet !== supplier), blockHash, id) }
    catch { throw new ApiError(409, 'O sorteio não tem doadores elegíveis suficientes para formar os dois grupos.') }
    this.store.db.run(`UPDATE campaign_expense_draws SET block_hash=?,first_panel=?,second_panel=?
      WHERE expense_id=? AND block_hash IS NULL`, [blockHash, JSON.stringify(panels.first), JSON.stringify(panels.second), id])
    const current = this.draw(id)
    if (current?.blockHash !== blockHash) throw new ApiError(409, 'O sorteio já foi concluído com outro bloco')
    return panels
  }

  replacement(id: string, current: ExpensePanels, old: string) {
    const draw = this.draw(id)
    const record = this.get(id)
    if (!draw?.blockHash || !draw.first || !draw.second || !record) throw new ApiError(409, 'Sorteio ainda não concluído')
    const supplier = paymentAddress(record.supplier).credential.hash.toString()
    try {
      return selectReplacement(draw.candidates.filter(candidate => candidate.wallet !== supplier), draw.blockHash, id,
        { first: draw.first, second: draw.second }, current, old)
    } catch (error) {
      throw new ApiError(409, error instanceof Error ? error.message : 'Reposição indisponível')
    }
  }

  create(campaignId: string, ownerId: number | null, input: CreateExpenseInput): ExpenseRecord {
    const campaign = this.store.campaignVaultSettings(campaignId)
    if (!campaign || campaign.owner !== ownerId || campaign.status !== 'active') throw new ApiError(403, 'Entre com a conta responsável por uma campanha ativa')
    const description = input.description.trim()
    if (!description || description.length > 300) throw new ApiError(400, 'Descreva a despesa em até 300 caracteres')
    if (!Number.isSafeInteger(input.amountLovelace) || input.amountLovelace <= 0) throw new ApiError(400, 'Informe um valor positivo em tADA')
    let supplier: string
    try { supplier = paymentAddress(input.supplier).address }
    catch { throw new ApiError(400, 'Informe uma carteira Cardano válida para o fornecedor') }
    const id = randomUUID()
    if (input.photo && !['image/jpeg', 'image/png'].includes(input.photo.mime)) throw new ApiError(400, 'Envie uma foto JPEG ou PNG.')
    const photoHash = input.photo ? documentHash(input.photo) : null
    const budgetHash = input.budget
      ? documentHash({ bytes: input.budget, mime: input.mime ?? '' })
      : sha256(canonical({ id, campaignId, description, supplier, amountCents: input.amountCents ?? null, amountLovelace: input.amountLovelace, photoHash }))
    this.store.db.run(`INSERT INTO campaign_expenses
      (id,campaign_id,description,amount_lovelace,amount_cents,supplier,budget,budget_mime,budget_hash,status,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,'draft',?)`,
      [id,campaignId,description,input.amountLovelace,input.amountCents ?? null,supplier,
        input.photo?.bytes ?? input.budget ?? new Uint8Array(),input.photo?.mime ?? input.mime ?? '',budgetHash,new Date().toISOString()])
    return this.get(id)!
  }

  /** Only the reconciler may call this after checking the transaction on the configured network. */
  confirmPayment(id: string, txHash: string): ExpenseRecord {
    if (!/^[a-f0-9]{64}$/i.test(txHash)) throw new ApiError(400, 'Hash de transação inválido')
    const result = this.store.db.run("UPDATE campaign_expenses SET status='paid',payment_tx_hash=? WHERE id=? AND status IN ('voting','approved')", [txHash,id])
    if (!result.changes) {
      const existing = this.get(id)
      if (!existing || existing.paymentTxHash !== txHash) throw new ApiError(409, 'Pagamento ainda não confirmado')
    }
    return this.get(id)!
  }

  attachReceipt(id: string, ownerId: number | null, bytes: Uint8Array, mime: string): ExpenseRecord {
    const record = this.get(id)
    if (!record || this.store.campaignVaultSettings(record.campaignId)?.owner !== ownerId) {
      throw new ApiError(403, 'Entre com a conta responsável pela campanha')
    }
    const hash = documentHash({ bytes, mime })
    const result = this.store.db.run(`UPDATE campaign_expenses SET final_receipt=?,final_receipt_mime=?,final_receipt_hash=?
      WHERE id=? AND status='paid'`, [bytes,mime,hash,id])
    if (!result.changes) throw new ApiError(409, 'Confirme o pagamento e entre com a conta responsável antes de anexar o comprovante')
    return this.get(id)!
  }
}
