import { mkdirSync, chmodSync } from 'node:fs'
import { Store } from './store'
import { Blockchain } from './blockchain'
import { LocalPreviewWallet } from './localWallet'
import { createApi } from './app'
import { CampaignVault } from './vault'
import { readServerConfig } from './config'

const config = readServerConfig(process.env)
process.umask(0o077)
mkdirSync('data',{recursive:true,mode:0o700})
chmodSync('data',0o700)
const store=new Store(process.env.DATABASE_PATH||'data/ajuri.sqlite')
const chain=new Blockchain(store, process.env.BLOCKFROST_PROJECT_ID, process.env.CARDANO_NETWORK)
const localWallet = config.auditLocalWallet ? new LocalPreviewWallet(chain) : undefined
const vaultDemo = config.vaultLocalDemo
  ? { organizer: localWallet ?? new LocalPreviewWallet(chain), community: new LocalPreviewWallet(chain, `data/${chain.network}-vault-community.json`, false) }
  : undefined
const [organizerAddress, communityAddress] = vaultDemo
  ? await Promise.all([vaultDemo.organizer, vaultDemo.community].map(async local => (await local.get()).getChangeAddress()))
  : [config.organizerAddress, config.communityAddress]
const vault = new CampaignVault(store, chain, organizerAddress, communityAddress)
const badgeIssuer = config.badgesEnabled
  ? new LocalPreviewWallet(chain, `data/${chain.network}-badge-issuer.json`, false)
  : undefined
const libraryWallet = new LocalPreviewWallet(chain, `data/${chain.network}-library-receiving.json`, false)
const api=createApi(store,chain,config.password,config.origin,localWallet,vault,vaultDemo,true,badgeIssuer,
  async () => (await libraryWallet.get()).getChangeAddress())
const server=Bun.serve({hostname:'127.0.0.1',port:Number(process.env.API_PORT||3001),maxRequestBodySize:6*1024*1024,fetch:api})
console.log(`Ajuri API: ${server.url} | SQLite persistente | Cardano ${chain.network}: ${chain.provider?'configurada':'aguardando BLOCKFROST_PROJECT_ID'}`)
if(!process.env.AJURI_ADMIN_PASSWORD)console.log('Acesso de teste: usuário admin (configure AJURI_ADMIN_PASSWORD para alterar a senha)')
if (badgeIssuer) {
  void badgeIssuer.get().then(async wallet => {
    console.log(`Endereço público para abastecer a emissão de badges com tADA: ${await wallet.getChangeAddress()}`)
  }).catch(() => console.error('Não foi possível iniciar a carteira emissora de badges.'))
}
