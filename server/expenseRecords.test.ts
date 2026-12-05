import { expect, test } from 'bun:test'
import { Store } from './store'
import { ExpenseRecords } from './expenseRecords'
import { paymentDestination } from './vaultTransactions'

const supplier = paymentDestination('1'.repeat(56))

function fixture() {
  const store = new Store(':memory:')
  store.db.run("INSERT INTO accounts(id,username,name,password_hash) VALUES(10,'organizer','Organização','test')")
  store.db.run("INSERT INTO created_campaigns(id,owner_id,title,place,category,description,goal_cents,status) VALUES('campaign-1',10,'Biblioteca','Manaus','Educação','Livros',10000,'active')")
  return { store, records: new ExpenseRecords(store) }
}

test('proposta guarda orçamento e hash sem aceitar outra conta', () => {
  const { records } = fixture()
  const budget = new TextEncoder().encode('%PDF-1.4\nproposta de estantes')
  expect(() => records.create('campaign-1', 11, {
    description: 'Estantes', amountLovelace: 3_000_000,
    supplier, budget, mime: 'application/pdf',
  })).toThrow('responsável')
  const created = records.create('campaign-1', 10, {
    description: 'Estantes', amountLovelace: 3_000_000,
    supplier, budget, mime: 'application/pdf',
  })
  expect(created.budgetHash).toMatch(/^[a-f0-9]{64}$/)
  expect(created.status).toBe('draft')
  expect(records.get(created.id)?.budgetHash).toBe(created.budgetHash)
})

test('comprovante final só entra depois do pagamento e conserva o hash', () => {
  const { records, store } = fixture()
  const created = records.create('campaign-1', 10, {
    description: 'Estantes', amountLovelace: 3_000_000,
    supplier, amountCents: 500,
  })
  expect(created).toMatchObject({ hasBudget: 0, amountCents: 500 })
  expect(created.budgetHash).toMatch(/^[a-f0-9]{64}$/)
  expect(() => records.attachReceipt(created.id, 10, new TextEncoder().encode('%PDF-1.4\nrecibo'), 'application/pdf')).toThrow('pagamento')
  expect(() => records.confirmPayment(created.id, 'a'.repeat(64))).toThrow('Pagamento')
  store.db.run("UPDATE campaign_expenses SET status='voting' WHERE id=?", [created.id])
  records.confirmPayment(created.id, 'a'.repeat(64))
  const receipt = records.attachReceipt(created.id, 10, new TextEncoder().encode('%PDF-1.4\nrecibo'), 'application/pdf')
  expect(receipt.finalReceiptHash).toMatch(/^[a-f0-9]{64}$/)
  expect(receipt.paymentTxHash).toBe('a'.repeat(64))
})

test('campanha da conta administrativa pode registrar orçamento e comprovante', () => {
  const store = new Store(':memory:')
  store.db.run("INSERT INTO created_campaigns(id,owner_id,title,place,category,description,goal_cents,status,vault_version) VALUES('campaign-admin',NULL,'Biblioteca','Manaus','Educação','Livros',10000,'active',2)")
  const records = new ExpenseRecords(store)
  const created = records.create('campaign-admin', null, {
    description: 'Estantes', amountLovelace: 3_000_000, supplier,
    budget: new TextEncoder().encode('%PDF-1.4\norcamento'), mime: 'application/pdf',
  })
  records.markVoting(created.id)
  records.confirmPayment(created.id, 'b'.repeat(64))
  expect(records.attachReceipt(created.id, null, new TextEncoder().encode('%PDF-1.4\ncomprovante'), 'application/pdf').finalReceiptHash).toMatch(/^[a-f0-9]{64}$/)
  store.db.close()
})
