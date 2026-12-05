import { MeshWallet } from '@meshsdk/core'
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs'
import type { Blockchain } from './blockchain'
import { ApiError } from './store'

/** Dedicated testnet signer for local presentations. Never returned by the HTTP API. */
export class LocalPreviewWallet {
  private instance:Promise<MeshWallet>|null=null
  constructor(private chain:Blockchain,private path = `data/${chain.network}-wallet.json`, private useConfiguredMnemonic = true) {}
  async get() {
    if(!this.chain.provider)throw new ApiError(503,'Configure a Blockfrost primeiro')
    if(!this.instance)this.instance=this.create()
    return this.instance
  }
  private async create() {
    let words:string[]
    const mnemonic = this.chain.network === 'preprod' ? process.env.AJURI_PREPROD_MNEMONIC : process.env.AJURI_PREVIEW_MNEMONIC
    if(mnemonic && this.useConfiguredMnemonic) words=mnemonic.trim().split(/\s+/)
    else if(existsSync(this.path)) words=(JSON.parse(readFileSync(this.path,'utf8')) as {words:string[]}).words
    else {
      words=MeshWallet.brew() as string[]
      writeFileSync(this.path,JSON.stringify({network:this.chain.network,createdAt:new Date().toISOString(),words},null,2),{mode:0o600,flag:'wx'})
    }
    if(![15,24].includes(words.length))throw new ApiError(500,'A frase de recuperação da carteira local deve ter 15 ou 24 palavras')
    if(existsSync(this.path))chmodSync(this.path,0o600)
    const wallet=new MeshWallet({networkId:0,fetcher:this.chain.provider!,submitter:this.chain.provider!,key:{type:'mnemonic',words}})
    await wallet.init();return wallet
  }
}
