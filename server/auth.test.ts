import { expect, spyOn, test } from 'bun:test'
import { Store, sha256 } from './store'
import { Blockchain } from './blockchain'
import { createApi } from './app'
import { createAccountSessions } from './accountSessions'
import { MeshWallet } from '@meshsdk/core'

const origin = 'http://localhost:5173'
const address = 'addr_test1qpes2yu0mwltmztfwnj22kgmehn5gyp65cdmr4ep6q8wx5gncfyw6paqyhkla9fzh5y8v9rx0g8p362298fc898uajjs44fy5k'

test('tentativas inválidas em outro usuário não bloqueiam a conta correta', async () => {
  const store = new Store(':memory:')
  try {
    const app = createApi(store, new Blockchain(store, ''), 'test-password')
    const login = (username: string, password: string) => app(new Request(origin + '/api/login', {
      method: 'POST', headers: { origin }, body: JSON.stringify({ username, password }),
    }))
    for (let i = 0; i < 10; i++) expect((await login('outra-conta', 'incorreta')).status).toBe(401)
    expect((await login('outra-conta', 'incorreta')).status).toBe(429)
    expect((await login('admin', 'test-password')).status).toBe(200)
  } finally { store.db.close() }
})

test('entrada na conta revoga a carteira visitante e remove cookies antigos', async () => {
  const store = new Store(':memory:')
  try {
    const app = createApi(store, new Blockchain(store, ''), 'test-password')
    const token = 'a'.repeat(64)
    store.db.run('INSERT INTO vault_logins(token,address,expires) VALUES(?,?,?)', [sha256(token), address, Date.now() + 60000])
    const response = await app(new Request(origin + '/api/login', {
      method: 'POST', headers: { origin, cookie: `ajuri_vault_session=${token}` },
      body: JSON.stringify({ username: 'admin', password: 'test-password' }),
    }))
    expect(response.status).toBe(200)
    expect(store.db.query('SELECT * FROM vault_logins').all()).toHaveLength(0)
    const cookies = response.headers.getSetCookie()
    expect(cookies.some(c => c.startsWith('ajuri_vault_session=;') && c.includes('Path=/api;'))).toBe(true)
    expect(cookies.some(c => c.startsWith('ajuri_vault_session=;') && c.includes('Path=/api/vault;'))).toBe(true)
  } finally { store.db.close() }
})

test('cookies da carteira usam o mesmo escopo da conta e logout limpa desafio e sessão', async () => {
  const store = new Store(':memory:')
  try {
    const app = createApi(store, new Blockchain(store, ''), 'test-password')
    const request = (path: string, body: unknown) => app(new Request(origin + '/api' + path, {
      method: 'POST', headers: { origin }, body: JSON.stringify(body),
    }))
    const challenge = await request('/vault/wallet/challenge', { address })
    expect(challenge.status).toBe(200)
    expect(challenge.headers.getSetCookie().some(c => c.includes('Path=/api;') && c.includes('Max-Age=300'))).toBe(true)
    const logout = await request('/logout', {})
    expect(logout.headers.getSetCookie().filter(c => c.includes('ajuri_vault_'))).toHaveLength(4)
  } finally { store.db.close() }
})

test('carteira autenticada consegue configurar um cofre na Preview', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '', 'preview')
    chain.provider = {} as NonNullable<typeof chain.provider>
    const app = createApi(store, chain, 'test-password')
    let cookie = ''
    const request = async (path: string, body: unknown) => {
      const response = await app(new Request(origin + '/api' + path, { method: 'POST', headers: { origin, cookie }, body: JSON.stringify(body) }))
      return { response, data: await response.json() }
    }
    const registered = await request('/register', { name: 'Teste', username: 'configuracao', password: 'senha-de-teste' })
    cookie = registered.response.headers.getSetCookie()[0].split(';')[0]
    const id = crypto.randomUUID()
    await request('/campaigns', { id, title: 'Teste', place: 'Brasília', category: 'Outros', description: 'Teste de configuração', goal: 100 })
    store.db.run('UPDATE created_campaigns SET vault_version=1 WHERE id=?', [id])
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words: MeshWallet.brew() as string[] } })
    await wallet.init()
    const owner = await wallet.getChangeAddress()
    const challenge = await request('/vault/wallet/challenge', { address: owner })
    cookie += '; ' + challenge.response.headers.getSetCookie()[0].split(';')[0]
    const signature = await wallet.signData(challenge.data.message, owner)
    const verified = await request('/vault/wallet/verify', { signature })
    expect(verified.response.status).toBe(200)
    cookie += '; ' + verified.response.headers.getSetCookie()[0].split(';')[0]
    expect((await request(`/vault/campaigns/${id}/configure`, { communityAddress: address })).response.status).toBe(200)
  } finally { store.db.close() }
})

test('troca de senha exige a atual e revoga sessões anteriores', async () => {
  const store = new Store(':memory:')
  try {
    const app = createApi(store, new Blockchain(store, ''), 'test-password')
    const request = (path: string, body?: unknown, cookie = '') => app(new Request(origin + '/api' + path, {
      method: body ? 'POST' : 'GET', headers: { origin, cookie }, body: body ? JSON.stringify(body) : undefined,
    }))
    const registration = await request('/register', { username: 'senha-teste', name: 'Teste', password: 'senha-antiga' })
    const cookie = registration.headers.getSetCookie()[0].split(';')[0]
    const login = await request('/login', { username: 'senha-teste', password: 'senha-antiga' })
    const other = login.headers.getSetCookie()[0].split(';')[0]
    expect((await request('/account/password', { currentPassword: 'errada', password: 'nova-senha-forte' }, cookie)).status).toBe(401)
    const changed = await request('/account/password', { currentPassword: 'senha-antiga', password: 'nova-senha-forte' }, cookie)
    expect(changed.status).toBe(200)
    expect((await (await request('/state', undefined, other)).json()).account).toBeNull()
    expect((await (await request('/state', undefined, cookie)).json()).account).toBeNull()
    expect((await request('/login', { username: 'senha-teste', password: 'senha-antiga' })).status).toBe(401)
    expect((await request('/login', { username: 'senha-teste', password: 'nova-senha-forte' })).status).toBe(200)
  } finally { store.db.close() }
})

test('login que verificou a senha antiga não cria sessão após a troca de senha', async () => {
  const store = new Store(':memory:')
  const original = Bun.password.verify.bind(Bun.password)
  let unblock!: () => void, started!: () => void
  const blocked = new Promise<void>(resolve => { unblock = resolve })
  const verifying = new Promise<void>(resolve => { started = resolve })
  let intercepted = false
  const spy = spyOn(Bun.password, 'verify').mockImplementation(async (password, hash) => {
    const result = await original(password, hash)
    if (!intercepted && password === 'senha-antiga') { intercepted = true; started(); await blocked }
    return result
  })
  try {
    const app = createApi(store, new Blockchain(store, ''), 'test-password')
    const request = (path: string, body: unknown, cookie = '') => app(new Request(origin + '/api' + path, {
      method: 'POST', headers: { origin, cookie }, body: JSON.stringify(body),
    }))
    const registration = await request('/register', { username: 'corrida-login', name: 'Teste', password: 'senha-antiga' })
    const cookie = registration.headers.getSetCookie()[0].split(';')[0]
    const pending = request('/login', { username: 'corrida-login', password: 'senha-antiga' })
    await verifying
    expect((await request('/account/password', { currentPassword: 'senha-antiga', password: 'senha-renovada' }, cookie)).status).toBe(200)
    unblock()
    expect((await pending).status).toBe(401)
  } finally { unblock(); spy.mockRestore(); store.db.close() }
})

test('falha confirmada da Cardano encerra o envio sem publicar o evento', async () => {
  const store = new Store(':memory:')
  try {
    const chain = new Blockchain(store, '')
    chain.provider = {} as NonNullable<typeof chain.provider>
    const event = store.events()[0]
    store.db.run('INSERT INTO jobs(id,sequence,status,tx_hash,unsigned_tx,expires,event_hash,owner) VALUES(?,?,?,?,?,?,?,?)', [
      'failed-job', event.sequence, 'submitted', 'a'.repeat(64), '00', Date.now() + 60000, event.eventHash, 'b'.repeat(56),
    ])
    chain.transactionStatus = async () => 'failed'
    await chain.sync()
    expect(chain.job()?.status).toBe('failed')
    expect(store.events()[0].txHash).toBeNull()
    expect((await chain.sync()).job?.status).toBe('failed')
  } finally { store.db.close() }
})

test('cadastro pode ser repetido quando o banco falha ao criar a primeira sessão', async () => {
  const store = new Store(':memory:')
  try {
    const accounts = createAccountSessions(store, 'test-password', origin)
    const registration = () => accounts.register(new Request(origin + '/api/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'moradora', name: 'Moradora', password: 'teste-cadastro' }),
    }), null)
    store.db.exec("CREATE TEMP TRIGGER fail_session BEFORE INSERT ON sessions BEGIN SELECT RAISE(ABORT, 'sessão indisponível'); END")
    await expect(registration()).rejects.toThrow('sessão indisponível')
    expect(store.db.query('SELECT id FROM accounts').get()).toBeNull()
    store.db.exec('DROP TRIGGER fail_session')
    expect((await registration()).has('Set-Cookie')).toBe(true)
  } finally {
    store.db.close()
  }
})
