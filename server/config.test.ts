import { expect, test } from 'bun:test'
import { createApi } from './app'
import { Blockchain } from './blockchain'
import { readServerConfig } from './config'
import { Store } from './store'

const shared = { APP_ORIGIN: 'https://ajuri.example.test', AJURI_ADMIN_PASSWORD: 'senha-sintetica-de-teste' }

test('preserva a origem, senha e carteira local de demonstração por padrão', () => {
  expect(readServerConfig({})).toMatchObject({
    origin: 'http://localhost:5173', password: 'admin', auditLocalWallet: true, vaultLocalDemo: false, badgesEnabled: false,
  })
})

test.each(['http://localhost:8080', 'http://127.0.0.1:5173', 'http://127.42.0.8', 'http://[::1]:5173', 'https://[::1]'])('trata %s como loopback', origin => {
  expect(readServerConfig({ APP_ORIGIN: origin })).toMatchObject({ origin, auditLocalWallet: true, password: 'admin' })
})

test.each([
  '', 'localhost:5173', 'ftp://localhost', 'https://ajuri.example.test/', 'https://ajuri.example.test/gestao',
  'https://ajuri.example.test?', 'https://ajuri.example.test#', 'https://ajuri.example.test?q=1', 'https://ajuri.example.test#cofre',
  'https://usuario:senha@ajuri.example.test', 'https://AJURI.example.test', 'https://ajuri.example.test:443',
  ' http://localhost:5173', 'http://127.1:5173', 'http://[0:0:0:0:0:0:0:1]:5173',
])('rejeita origem fora da forma canônica: %s', APP_ORIGIN => {
  expect(() => readServerConfig({ ...shared, APP_ORIGIN })).toThrow('APP_ORIGIN deve ser')
})

test.each(['http://ajuri.example.test', 'http://localhost.example.test', 'http://127.example.test', 'http://[::2]'])('exige HTTPS fora de loopback: %s', APP_ORIGIN => {
  expect(() => readServerConfig({ ...shared, APP_ORIGIN })).toThrow('fora de loopback exige HTTPS')
})

test.each([undefined, '', 'admin', ' ADMIN ', '  ', 'x'.repeat(129)])('exige senha administrativa explícita e utilizável para origem compartilhada', AJURI_ADMIN_PASSWORD => {
  expect(() => readServerConfig({ ...shared, AJURI_ADMIN_PASSWORD })).toThrow('Configure AJURI_ADMIN_PASSWORD')
})

test.each(['AJURI_AUDIT_LOCAL_WALLET', 'AJURI_VAULT_LOCAL_DEMO', 'AJURI_BADGES_ENABLED', 'AJURI_PREVIEW_MNEMONIC', 'AJURI_PREPROD_MNEMONIC'])('rejeita configuração de custódia compartilhada em %s', key => {
  const value = key.endsWith('MNEMONIC') ? 'seed-ficticia-exclusiva-do-teste' : '1'
  expect(() => readServerConfig({ ...shared, [key]: value })).toThrow('fora de loopback não permite assinadores custodiados')
})

test('valida seleções locais explícitas e preserva o cofre demo independente da auditoria', () => {
  const local = { BLOCKFROST_PROJECT_ID: 'preview-sintetico', AJURI_AUDIT_LOCAL_WALLET: '0', AJURI_VAULT_LOCAL_DEMO: '1', AJURI_BADGES_ENABLED: '1' }
  expect(readServerConfig(local)).toMatchObject({ auditLocalWallet: false, vaultLocalDemo: true, badgesEnabled: true })
  expect(() => readServerConfig({ AJURI_AUDIT_LOCAL_WALLET: 'false' })).toThrow('AJURI_AUDIT_LOCAL_WALLET deve ser 0 ou 1')
  expect(() => readServerConfig({ AJURI_VAULT_LOCAL_DEMO: '1' })).toThrow('Configure BLOCKFROST_PROJECT_ID')
  expect(() => readServerConfig({ AJURI_BADGES_ENABLED: '1' })).toThrow('Configure BLOCKFROST_PROJECT_ID')
  expect(() => readServerConfig({ ...local, AJURI_VAULT_COMMUNITY_ADDRESS: 'addr_test_sintetico' })).toThrow('os dois endereços de cofre estejam vazios')
})

test('origem compartilhada válida mantém health e usa cookies Secure na autenticação', async () => {
  const config = readServerConfig({ ...shared, AJURI_VAULT_ORGANIZER_ADDRESS: 'organizadora-ficticia', AJURI_VAULT_COMMUNITY_ADDRESS: 'comunidade-ficticia' })
  expect(config).toMatchObject({ auditLocalWallet: false, vaultLocalDemo: false, badgesEnabled: false, organizerAddress: 'organizadora-ficticia', communityAddress: 'comunidade-ficticia' })
  const store = new Store(':memory:')
  try {
    const api = createApi(store, new Blockchain(store, ''), config.password, config.origin)
    const health = await api(new Request(`${config.origin}/api/health`))
    expect(await health.json()).toEqual({ ok: true, network: 'preview', providerConfigured: false })
    const login = await api(new Request(`${config.origin}/api/login`, {
      method: 'POST', headers: { Origin: config.origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: config.password }),
    }))
    expect(login.status).toBe(200)
    const cookies = login.headers.getSetCookie()
    expect(cookies.length).toBeGreaterThan(0)
    for (const cookie of cookies) expect(cookie).toEndWith('; Secure')
    const localWallet = await api(new Request(`${config.origin}/api/wallet/local`, {
      method: 'POST', headers: { Origin: config.origin, Cookie: cookies[0].split(';')[0] },
    }))
    expect(localWallet.status).toBe(404)
  } finally {
    store.db.close()
  }
})
