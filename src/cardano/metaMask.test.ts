import { afterEach, expect, mock, test } from 'bun:test'

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const origins: string[] = []
const visibility: string[] = []
let injections = 0
const wallet = { getNetworkId:async()=>0, getChangeAddress:async()=> '00', getUtxos:async()=>[], getCollateral:async()=>[], signData:async()=>({key:'key',signature:'signature'}), signTx:async()=>'' }
const sdk = { init:(origin:string)=>origins.push(origin), getWidgetApi:async()=>({showWidget:(state:string)=>visibility.push(state),hideWidget:()=>visibility.push('hidden')}) }
mock.module('@nufi/dapp-client-core',()=>({default:sdk}))
mock.module('@nufi/dapp-client-cardano',()=>({initNufiDappCardanoSdk:()=>{
  injections++
  Object.assign(window,{cardano:{nufiSnap:{enable:async()=>wallet}}})
}}))
afterEach(()=>{if(originalWindow) Object.defineProperty(globalThis,'window',originalWindow);else Reflect.deleteProperty(globalThis,'window')})

test('MetaMask carrega Preview sob demanda, reutiliza o adaptador e não troca de rede silenciosamente',async()=>{
  Object.defineProperty(globalThis,'window',{value:{},configurable:true})
  const {enableWallet}=await import('./browserWallet')
  const {hideMetaMaskWidget}=await import('./metaMask')
  expect(origins).toEqual([])
  expect(await enableWallet('nufiSnap','preview')).toBe(wallet)
  expect(origins).toEqual(['https://wallet-preview-staging.nu.fi'])
  expect(await enableWallet('nufiSnap','preview')).toBe(wallet)
  expect(injections).toBe(1)
  expect(visibility).toEqual(['opened','opened'])
  await expect(enableWallet('nufiSnap','preprod')).rejects.toThrow('Recarregue')
  hideMetaMaskWidget()
  await Promise.resolve()
  expect(visibility.at(-1)).toBe('hidden')
})
