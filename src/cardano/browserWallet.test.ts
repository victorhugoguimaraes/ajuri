import { afterEach, expect, test } from 'bun:test'
import { enableWallet, installedWallets, walletError } from './browserWallet'

const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'window', original)
  else Reflect.deleteProperty(globalThis, 'window')
})
function inject(value: unknown) { Object.defineProperty(globalThis, 'window', { value, configurable: true }) }

test('Lace vem primeiro e provedores Ethereum não são carteiras Cardano', () => {
  inject({ ethereum: { isMetaMask: true }, cardano: {
    eternl: { name: 'Eternl', enable: async () => ({}) },
    lace: { name: 'Lace', enable: async () => ({}) }, invalid: {},
  } })
  expect(installedWallets().map(w => w.id)).toEqual(['lace', 'eternl'])
})
test('não aceita API incompleta como carteira conectada', async () => {
  inject({ cardano: { lace: { name: 'Lace', enable: async () => ({ getNetworkId: async () => 0 }) } } })
  await expect(enableWallet('lace')).rejects.toThrow('compatível')
})

test('MetaMask exige uma rede explícita antes de carregar o adaptador', async () => {
  inject({ ethereum: { isMetaMask: true } })
  await expect(enableWallet('nufiSnap')).rejects.toThrow('rede do Ajuri')
})
test('cancelamento de acesso e pedidos pendentes têm orientação compreensível', () => {
  expect(walletError({ code: 4001 }, 'Falhou')).toContain('cancelou')
  expect(walletError({ code: -32002 }, 'Falhou')).toContain('pendente')
})
