import { enableWallet, utf8Hex } from '../cardano/browserWallet'
import { hideMetaMaskWidget } from '../cardano/metaMask'
import { networkName, type TestNetwork } from '../domain/api'
import { api } from './client'
import { refreshBadgeNotifications } from './BadgeNotificationsContext'
import { useSyncExternalStore } from 'react'

type WalletConnection = {
  id: string
  wallet: Awaited<ReturnType<typeof enableWallet>>
  address: string
  rawAddress: string
  name: string
}
let connection: WalletConnection | undefined
let generation = 0
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const emit = () => { for (const listener of listeners) listener() }

export const currentVaultWallet = () => connection
export const useWalletConnection = () => useSyncExternalStore(subscribe, currentVaultWallet, () => undefined)
export function clearVaultWallet() {
  generation++
  connection = undefined
  hideMetaMaskWidget()
  emit()
}

export async function signInVaultWallet(id: string, network: TestNetwork, name: string, progress?: (message: string) => void) {
  const attempt = ++generation
  progress?.('Autorize o acesso ao Ajuri na extensão.')
  const wallet = await enableWallet(id, network)
  if (await wallet.getNetworkId() !== 0) throw new Error(`Selecione a rede ${networkName(network)} na carteira e tente novamente.`)
  const rawAddress = await wallet.getChangeAddress()
  if (attempt !== generation) throw new Error('A conexão foi cancelada. Tente novamente.')
  const { message } = await api<{ message: string }>('/vault/wallet/challenge', { address: rawAddress })
  progress?.('Confirme a mensagem na carteira. Esta assinatura não movimenta dinheiro.')
  const signature = await wallet.signData(rawAddress, utf8Hex(message))
  if (attempt !== generation) throw new Error('Sua conta mudou durante a conexão. Conecte novamente.')
  const { address } = await api<{ address: string }>('/vault/wallet/verify', { signature })
  if (attempt !== generation) throw new Error('Sua conta mudou durante a conexão. Conecte novamente.')
  connection = { id, wallet, address, rawAddress, name }
  emit()
  refreshBadgeNotifications()
  return connection
}
