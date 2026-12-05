// Read-only connectivity and unsigned transaction smoke check. Never submits a transaction.
import { BlockfrostProvider, MeshWallet, resolveTxHash } from '@meshsdk/core'
import { buildPublishReference, anchorAddress } from '../src/cardano/anchor'
const key=process.env.BLOCKFROST_PROJECT_ID
const network = process.env.CARDANO_NETWORK || (key?.startsWith('preprod') ? 'preprod' : 'preview')
if ((network !== 'preview' && network !== 'preprod') || !key?.startsWith(network)) throw new Error('Configure uma chave Blockfrost da rede de testes no .env')
const provider=new BlockfrostProvider(key)
const wallet=new MeshWallet({networkId:0,key:{type:'mnemonic',words:MeshWallet.brew() as string[]}})
await wallet.init()
const address=await wallet.getChangeAddress()
const adapter={getChangeAddressBech32:async()=>address,getNetworkId:async()=>0,getCollateralMesh:async()=>[],getUtxosMesh:async()=>[{input:{txHash:'00'.repeat(32),outputIndex:0},output:{address,amount:[{unit:'lovelace',quantity:'20000000'}]}}]}
const block=await provider.fetchLatestBlock()
const unsignedTx=await buildPublishReference(adapter,provider,network,Date.now()+600000)
console.log(JSON.stringify({network,provider:'connected',block:block.hash,scriptAddress:anchorAddress(network),unsignedTransactionHash:resolveTxHash(unsignedTx),submitted:false,note:'UTxO sintético: apenas valida montagem e parâmetros; não é uma transação financiada.'},null,2))
