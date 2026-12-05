// CIP-30 remains in the browser. Transaction construction and verification stay on the API.
import type { TestNetwork } from '../domain/api'
import { prepareMetaMask } from './metaMask'
export type Cip30Wallet = {
  getNetworkId():Promise<number>
  getChangeAddress():Promise<string>
  getUtxos():Promise<string[]|null>
  getCollateral():Promise<string[]|null>
  signData(address:string,payload:string):Promise<{key:string;signature:string}>
  signTx(tx:string,partialSign:boolean):Promise<string>
}
type Extension={name?:string;enable():Promise<Cip30Wallet>}
function extensions() {
  return typeof window === 'undefined' ? {} : (window as unknown as {cardano?:Record<string,Extension>}).cardano ?? {}
}
export function installedWallets() {
  return Object.entries(extensions()).filter(([,w])=>typeof w?.enable==='function')
    .map(([id,w])=>({id,name:typeof w.name === 'string' ? w.name : id}))
    .sort((a,b)=>a.id === 'lace' ? -1 : b.id === 'lace' ? 1 : a.name.localeCompare(b.name))
}
export async function enableWallet(id:string, network?:TestNetwork) {
  if (id === 'nufiSnap') {
    if (!network) throw new Error('Selecione a rede do Ajuri antes de conectar a MetaMask.')
    await prepareMetaMask(network)
  }
  const extension=extensions()[id]
  if(!extension)throw new Error('Extensão de carteira não encontrada neste navegador')
  const wallet = await extension.enable()
  if (!wallet || ['getNetworkId','getChangeAddress','getUtxos','signData','signTx'].some(key => typeof wallet[key as keyof Cip30Wallet] !== 'function')) {
    throw new Error('Esta extensão não disponibilizou uma conexão Cardano compatível. Atualize a carteira e tente de novo.')
  }
  return wallet
}

export function walletError(error: unknown, fallback: string, op?: 'signData' | 'signTx') {
  if (error && typeof error === 'object' && 'code' in error) {
    if (error.code === 4001) return 'Você cancelou a conexão. Pode tentar novamente quando quiser.'
    if (error.code === -32002) return 'Já existe um pedido pendente. Abra a extensão da carteira para responder.'
    if (error.code === -4) return 'A conta da carteira mudou. Conecte a extensão novamente.'
    if (error.code === -3) return 'A carteira recusou o acesso. Abra a extensão e autorize o Ajuri.'
    if ((op === 'signData' && error.code === 3) || (op === 'signTx' && error.code === 2)) {
      return 'Você cancelou a assinatura. Tente novamente quando quiser.'
    }
  }
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'info' in error && typeof error.info === 'string') return `${fallback} ${error.info}`
  return fallback
}

export const utf8Hex=(value:string)=>Array.from(new TextEncoder().encode(value),b=>b.toString(16).padStart(2,'0')).join('')
