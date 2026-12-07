import { expect, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mConStr0, resolveTxHash, serializeData } from '@meshsdk/core'
import { Blockchain } from './blockchain'
import { Store } from './store'

// Minimal CBOR with no inputs or outputs and a dummy witness. It is never sent to a network.
const unsignedTx = '84a3008001800200a0f5f6'
const signedTx = '84a3008001800200a10081825820' + '11'.repeat(32) + '5840' + '22'.repeat(64) + 'f5f6'
const txHash = resolveTxHash(unsignedTx)
const owner = '33'.repeat(28)
const jobId = 'fixture-anchor'
const signedKey = `signed-${jobId}`

function prepareJob(store: Store) {
  const event = store.events()[0]
  store.db.run(
    'INSERT INTO jobs(id,sequence,status,tx_hash,unsigned_tx,expires,event_hash,owner) VALUES(?,?,?,?,?,?,?,?)',
    [jobId, event.sequence, 'prepared', txHash, unsignedTx, Date.now() + 600_000, event.eventHash, owner],
  )
}

test('falha ao marcar envio da âncora desfaz a gravação do corpo e impede envio ao provedor', async () => {
  const store = new Store(':memory:')
  try {
    prepareJob(store)
    store.db.exec(`
      CREATE TEMP TRIGGER fail_anchor_submit BEFORE UPDATE OF status ON jobs
      WHEN NEW.status='submitted'
      BEGIN SELECT RAISE(ABORT, 'falha sintética no status'); END;
    `)
    const chain = new Blockchain(store, '')
    let broadcasts = 0
    chain.provider = { submitTx: async () => { broadcasts++; return txHash } } as never

    await expect(chain.submit(jobId, signedTx)).rejects.toThrow('falha sintética no status')
    expect(store.get(signedKey)).toBeUndefined()
    expect(chain.job()?.status).toBe('prepared')
    expect(broadcasts).toBe(0)
  } finally {
    store.db.close()
  }
})

test('reenvia a mesma âncora após reabrir o banco e perder a primeira resposta', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ajuri-anchor-'))
  const path = join(folder, 'anchor.sqlite')
  const sent: { body: string; hash: string }[] = []
  const lookedUp: string[] = []
  const observedBeforeSend: ({ body: string; status: string } | null)[] = []
  try {
    const store = new Store(path)
    try {
      prepareJob(store)
      const chain = new Blockchain(store, '')
      const reader = new Database(path, { readonly: true })
      try {
        chain.provider = {
          async submitTx(body: string) {
            observedBeforeSend.push(reader.query<{ body: string; status: string }, [string, string]>(
              'SELECT settings.value AS body, jobs.status FROM jobs, settings WHERE jobs.id=? AND settings.key=?',
            ).get(jobId, signedKey))
            sent.push({ body, hash: resolveTxHash(body) })
            throw new Error('resposta perdida')
          },
        } as never
        await expect(chain.submit(jobId, signedTx)).rejects.toMatchObject({ status: 502, message: expect.stringContaining('Envio sem confirmação de resposta') })
        expect(observedBeforeSend).toEqual([{ body: signedTx, status: 'submitted' }])
        expect(sent).toEqual([{ body: signedTx, hash: txHash }])
      } finally {
        reader.close()
      }
    } finally {
      store.db.close()
    }

    const reopened = new Store(path)
    try {
      const chain = new Blockchain(reopened, '')
      const event = reopened.events()[0]
      let confirmed = false
      chain.transactionStatus = async hash => {
        lookedUp.push(hash)
        return confirmed ? 'confirmed' : 'missing'
      }
      chain.provider = {
        async submitTx(body: string) {
          const hash = resolveTxHash(body)
          sent.push({ body, hash })
          return hash
        },
        async fetchUTxOs(hash: string) {
          return [{
            input: { txHash: hash, outputIndex: 0 },
            output: {
              address: chain.status().scriptAddress,
              plutusData: serializeData(mConStr0([owner, Buffer.from('aurora-biblioteca').toString('hex'), BigInt(event.sequence), event.eventHash])),
            },
          }]
        },
      } as never

      expect(reopened.get(signedKey)).toBe(signedTx)
      expect(await chain.submit(jobId, signedTx)).toMatchObject({ status: 'submitted', txHash })
      expect(sent).toHaveLength(1)
      expect((await chain.retry(jobId)).job).toMatchObject({ status: 'submitted', txHash })
      expect(sent).toEqual([{ body: signedTx, hash: txHash }, { body: signedTx, hash: txHash }])
      expect(reopened.events()[0].txHash).toBeNull()

      confirmed = true
      expect((await chain.retry(jobId)).job).toMatchObject({ status: 'confirmed', txHash })
      expect(lookedUp).toEqual([txHash, txHash])
      expect(sent).toHaveLength(2)
      expect(reopened.events()[0].txHash).toBe(txHash)
    } finally {
      reopened.db.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('seleciona somente o primeiro evento pendente na ordem de publicação', () => {
  const store = new Store(':memory:')
  try {
    store.event('teste', { id: 1 })
    store.event('teste', { id: 2 })
    for (let sequence = 0; sequence < 3; sequence++) {
      expect(store.nextUnpublishedEvent()).toEqual({ sequence, eventHash: store.eventHashAt(sequence)! })
      store.db.run('UPDATE events SET tx_hash=? WHERE sequence=?', [txHash, sequence])
    }
    expect(store.nextUnpublishedEvent()).toBeNull()
  } finally {
    store.db.close()
  }
})
