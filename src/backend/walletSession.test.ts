import { afterEach, expect, test } from 'bun:test'
import { clearVaultWallet, currentVaultWallet, signInVaultWallet } from './walletSession'
import { utf8Hex } from '../cardano/browserWallet'

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const originalFetch = globalThis.fetch
afterEach(() => {
  clearVaultWallet()
  globalThis.fetch = originalFetch
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

function fixture(network = 0, signData = async (_address: string, _payload: string) => ({ key: 'key', signature: 'signature' })) {
  const calls: string[] = []
  const wallet = { getNetworkId: async () => network, getChangeAddress: async () => '00', getUtxos: async () => [], signData, signTx: async () => '' }
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { cardano: { lace: { name: 'Lace', enable: async () => wallet } } } })
  globalThis.fetch = (async (path: unknown) => {
    calls.push(String(path))
    return Response.json(String(path).endsWith('/challenge') ? { message: 'Desafio Ajuri' } : { address: 'addr_test1_verified' })
  }) as typeof fetch
  return { calls, wallet }
}

test('Lace assina o desafio em hexadecimal e só conecta após verificação na API', async () => {
  let signed = ''
  const { calls } = fixture(0, async (_address, payload) => { signed = payload; return { key: 'key', signature: 'signature' } })
  const connection = await signInVaultWallet('lace', 'preview', 'Lace')
  expect(signed).toBe(utf8Hex('Desafio Ajuri'))
  expect(calls).toEqual(['/api/vault/wallet/challenge', '/api/vault/wallet/verify'])
  expect(currentVaultWallet()).toBe(connection)
})

test('carteira na Mainnet não chega a pedir assinatura', async () => {
  const { calls } = fixture(1)
  await expect(signInVaultWallet('lace', 'preview', 'Lace')).rejects.toThrow('Preview')
  expect(calls).toHaveLength(0)
  expect(currentVaultWallet()).toBeUndefined()
})

test('sair enquanto a assinatura está aberta não restaura a conexão', async () => {
  let resolveSignature!: (signature: { key: string; signature: string }) => void
  let started!: () => void
  const signing = new Promise<void>(resolve => { started = resolve })
  const signature = new Promise<{ key: string; signature: string }>(resolve => { resolveSignature = resolve })
  const { calls } = fixture(0, async () => { started(); return signature })
  const pending = signInVaultWallet('lace', 'preview', 'Lace')
  await signing
  clearVaultWallet()
  resolveSignature({ key: 'key', signature: 'signature' })
  await expect(pending).rejects.toThrow('conta mudou')
  expect(calls).toEqual(['/api/vault/wallet/challenge'])
  expect(currentVaultWallet()).toBeUndefined()
})
