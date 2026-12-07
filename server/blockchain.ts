import { BlockfrostProvider, deserializeAddress, deserializeDatum, resolveTxHash, type UTxO } from '@meshsdk/core'
import { anchorAddress, buildCreateAnchor, buildAppendAnchor, buildPublishReference, isAnchorReference, type CampaignAnchor } from '../src/cardano/anchor'
import { outputKey } from './walletInputs'
import { deserializeTx } from '@meshsdk/core-cst'
import { ApiError, Store } from './store'
import { networkName, type ChainJob, type ScriptReference, type TestNetwork } from '../src/domain/api'

type Job = { kind: ChainJob['kind']; id:string;sequence:number;status:ChainJob['status'];tx_hash:string;unsigned_tx:string;expires:number;event_hash:string;owner:string }
export class Blockchain {
  provider: BlockfrostProvider | null
  private busy=false
  private key:string|undefined
  readonly network: TestNetwork
  constructor(private store: Store, key = process.env.BLOCKFROST_PROJECT_ID, network = key?.startsWith('preprod') ? 'preprod' : 'preview') {
    if (network !== 'preview' && network !== 'preprod') throw new Error('CARDANO_NETWORK deve ser preview ou preprod')
    if (key && !key.startsWith(network)) throw new Error(`Use uma chave Blockfrost da rede ${networkName(network)}`)
    // Older databases recorded Preview transactions before the network setting existed.
    let storedNetwork = store.get('chain-network')
    if (storedNetwork === undefined && (this.job() || store.db.query("SELECT 1 FROM events WHERE tx_hash IS NOT NULL AND tx_hash<>'' LIMIT 1").get())) {
      storedNetwork = 'preview'
    }
    if (storedNetwork && storedNetwork !== network) throw new Error('O banco já tem histórico de outra rede. Configure outro DATABASE_PATH para mudar de rede.')
    this.network = network
    this.key=key
    this.provider=key?new BlockfrostProvider(key):null
  }
  async blockAt(height: number | 'latest'): Promise<{ hash: string; height: number }> {
    if (!this.key) throw new ApiError(503, 'Configure BLOCKFROST_PROJECT_ID no servidor')
    if (height !== 'latest' && (!Number.isSafeInteger(height) || height < 0)) throw new ApiError(400, 'Altura de bloco inválida')
    const response = await fetch(`https://cardano-${this.network}.blockfrost.io/api/v0/blocks/${height}`, {
      headers: { project_id: this.key },
    })
    if (response.status === 404) throw new ApiError(409, 'Aguarde o próximo bloco da Cardano para concluir o sorteio')
    if (!response.ok) throw new ApiError(502, 'Não foi possível consultar o bloco da Cardano')
    const block = await response.json() as { hash?: unknown; height?: unknown }
    if (typeof block.hash !== 'string' || !/^[a-f0-9]{64}$/i.test(block.hash)
      || typeof block.height !== 'number' || !Number.isSafeInteger(block.height)) {
      throw new ApiError(502, 'Resposta inválida sobre o bloco da Cardano')
    }
    return { hash: block.hash, height: block.height }
  }
  latestBlock() { return this.blockAt('latest') }
  async addressTransactions(address: string, from: string) {
    const data = await this.donationChainRead(`/addresses/${address}/transactions?order=asc&count=10&from=${from}`)
    return (data ?? []) as { tx_hash: string; block_height: number; tx_index: number }[]
  }
  async transactionTransfers(hash: string) {
    return await this.donationChainRead(`/txs/${hash}/utxos`) as {
      inputs: { address: string; reference?: boolean; collateral?: boolean }[]
      outputs: { address: string; amount: { unit: string; quantity: string }[]; collateral?: boolean }[]
    } | null
  }
  private async donationChainRead(path: string) {
    const response = await fetch(`https://cardano-${this.network}.blockfrost.io/api/v0${path}`, {
      headers: { project_id: this.key! }, signal: AbortSignal.timeout(10000),
    })
    if (response.status === 404) return null
    if (!response.ok) throw new ApiError(502, 'Não foi possível consultar as doações na Cardano.')
    return response.json()
  }
  job() { return this.store.db.query('SELECT * FROM jobs ORDER BY rowid DESC LIMIT 1').get() as Job | null }
  private reference(): ScriptReference | null {
    const saved = this.store.get('chain-script-reference')
    return saved ? JSON.parse(saved) as ScriptReference : null
  }

  status(includeCbor=false) {
    const job=this.job()
    return {network:this.network,configured:!!this.provider,owner:this.store.get('chain-owner')||null,scriptAddress:anchorAddress(this.network),reference:this.reference(),job:job?{kind:job.kind,id:job.id,sequence:job.sequence,status:job.status,txHash:job.tx_hash,eventHash:job.event_hash,expiresAt:job.expires,...(includeCbor&&job.status==='prepared'?{unsignedTx:job.unsigned_tx,feeLovelace:deserializeTx(job.unsigned_tx).body().fee().toString()}:{})}:null}
  }
  async prepare(address: string, refs: {txHash:string;outputIndex:number}[], collateralRefs: {txHash:string;outputIndex:number}[]) {
    if (!this.provider) throw new ApiError(503,'Configure BLOCKFROST_PROJECT_ID no servidor e reinicie a API')
    if (this.busy) throw new ApiError(409,'Uma transação já está sendo preparada')
    this.busy=true
    try {
      const owner=deserializeAddress(address).pubKeyHash
      if (!address.startsWith('addr_test1') || !owner) throw new ApiError(400,`Conecte uma carteira de pagamento na ${networkName(this.network)}`)
      if (process.env.CARDANO_OWNER_KEY_HASH && process.env.CARDANO_OWNER_KEY_HASH!==owner) throw new ApiError(403,'Esta carteira não é a responsável configurada')
      const registered=this.store.get('chain-owner')
      if (registered && registered!==owner) throw new ApiError(403,'Use a carteira responsável pelo registro desta campanha')
      const job=this.job()
      if (job && job.status!=='confirmed' && job.status!=='expired' && job.status!=='failed') {
        if (job.owner!==owner) throw new ApiError(403,'Transação reservada para outra carteira')
        if (job.status==='submitted') throw new ApiError(409,'Aguarde a confirmação da transação já enviada')
        return this.status(true).job!
      }
      const saved = this.reference()
      const scriptReference = saved
        ? (await this.provider.fetchAddressUTxOs(saved.address)).find(utxo =>
          utxo.input.txHash === saved.txHash && utxo.input.outputIndex === saved.outputIndex && isAnchorReference(utxo))
        : undefined
      if (saved && !scriptReference) this.store.db.run('DELETE FROM settings WHERE key=?', ['chain-script-reference'])
      const kind = scriptReference ? 'event' : 'reference'
      const record = scriptReference
        ? this.store.nextUnpublishedEvent()
        : { sequence: 0, eventHash: this.store.eventHashAt(0) }
      if (!record?.eventHash) throw new ApiError(409,'Todos os eventos já foram publicados')
      if (!Array.isArray(refs)||refs.length===0||refs.length>60) throw new ApiError(400,'Carteira sem UTxOs ou com seleção muito grande (máximo 60)')
      const hashes=[...new Set(refs.map(r=>r.txHash))]
      if (hashes.some(h=>!/^([a-f0-9]{64})$/.test(h))) throw new ApiError(400,'Referência de UTxO inválida')
      const available=(await Promise.all(hashes.map(h=>this.provider!.fetchUTxOs(h)))).flat()
      const outputsByRef = new Map(available.map(output => [outputKey(output.input), output]))
      const walletOutputs = refs.map(ref => {
        const output = outputsByRef.get(outputKey(ref))
        if (!output) throw new ApiError(409,'UTxO indisponível; atualize a carteira')
        return output
      })
      const utxos = walletOutputs.filter(utxo => !utxo.output.scriptRef)
      if (!utxos.length) throw new ApiError(409, 'A carteira precisa de tADA livre para taxas e depósitos')
      if (new Set(utxos.map(utxo => outputKey(utxo.input))).size !== utxos.length) throw new ApiError(400,'UTxOs repetidos')
      const collateralKeys = new Set(collateralRefs.map(outputKey))
      const collateral = utxos.filter(utxo => collateralKeys.has(outputKey(utxo.input))
        && utxo.output.amount.length === 1 && utxo.output.amount[0].unit === 'lovelace')
      const wallet={getChangeAddressBech32:async()=>address,getUtxosMesh:async()=>utxos,getCollateralMesh:async()=>collateral,getNetworkId:async()=>0}
      const expiresAt=Date.now()+600000
      let unsignedTx: string
      if (!scriptReference) {
        unsignedTx = await buildPublishReference(wallet, this.provider, this.network, expiresAt)
      } else if (record.sequence === 0) {
        const result = await buildCreateAnchor(wallet, this.provider, this.network, 'aurora-biblioteca', record.eventHash, expiresAt)
        unsignedTx = result.unsignedTx
      } else {
        const reference = this.store.get('chain-utxo')
        if (!reference) throw new ApiError(409, 'O registro inicial ainda não foi confirmado')
        const [hash, index] = reference.split('#')
        const canonical = (await this.provider.fetchAddressUTxOs(anchorAddress(this.network))).find(u => u.input.txHash === hash && u.input.outputIndex === Number(index))
        if (!canonical) throw new ApiError(409, 'UTxO canônico não encontrado ou já consumido. Não será criada outra raiz')
        const current = this.decode(canonical)
        const previousHash = this.store.eventHashAt(record.sequence - 1)
        if (current.ownerKeyHash !== owner || current.campaignId !== 'aurora-biblioteca' || current.sequence !== BigInt(record.sequence - 1) || current.lastEventHash !== previousHash) {
          throw new ApiError(409, 'O estado on-chain diverge do histórico local')
        }
        const result = await buildAppendAnchor(wallet, this.provider, this.network, canonical, current, record.eventHash, scriptReference, expiresAt)
        unsignedTx = result.unsignedTx
      }
      const eventHash = record.eventHash
      const id = crypto.randomUUID()
      const txHash = resolveTxHash(unsignedTx)
      this.store.db.transaction(() => {
        this.store.set('chain-network', this.network)
        this.store.set('chain-owner', owner)
        this.store.db.run('INSERT INTO jobs(id,sequence,status,tx_hash,unsigned_tx,expires,event_hash,owner,kind) VALUES(?,?,?,?,?,?,?,?,?)',
          [id, record.sequence, 'prepared', txHash, unsignedTx, expiresAt, eventHash, owner, kind])
      })()
      return this.status(true).job!
    } finally {this.busy=false}
  }
  decode(utxo: UTxO): CampaignAnchor {
    if(!utxo.output.plutusData) throw new ApiError(409,'Datum inline não encontrado')
    const d=deserializeDatum(utxo.output.plutusData) as {fields:({bytes?:string;int?:number|string})[]}
    if(!d.fields||d.fields.length!==4)throw new ApiError(409,'Datum inválido')
    return {ownerKeyHash:d.fields[0].bytes!,campaignId:Buffer.from(d.fields[1].bytes!,'hex').toString('utf8'),sequence:BigInt(d.fields[2].int!),lastEventHash:d.fields[3].bytes!}
  }
  async submit(id: string, signedTx: string) {
    // Persist the submitted intent before network I/O: retries reuse this exact body/hash.
    const job = this.store.db.transaction(() => {
      const prepared = this.job()
      if(!prepared||prepared.id!==id) throw new ApiError(409,'Transação não encontrada')
      if(prepared.status!=='prepared') return null
      if(Date.now()>prepared.expires)throw new ApiError(409,'A transação expirou; prepare novamente após um minuto')
      if(typeof signedTx!=='string'||signedTx.length>200000||!/^[a-f0-9]+$/i.test(signedTx)||resolveTxHash(signedTx)!==prepared.tx_hash)throw new ApiError(400,'A transação assinada difere da transação preparada')
      this.store.set(`signed-${id}`,signedTx)
      this.store.db.run('UPDATE jobs SET status=? WHERE id=?',['submitted',id])
      return prepared
    }).immediate()
    if(!job) return this.status().job
    try { const hash=await this.provider!.submitTx(signedTx);if(hash!==job.tx_hash)throw new Error('Hash de transação inesperado') }
    catch { throw new ApiError(502,'Envio sem confirmação de resposta. Use Verificar rede; a mesma transação poderá ser reenviada com segurança.') }
    return this.status().job
  }
  async retry(id:string) {
    const job=this.job(),signedTx=this.store.get(`signed-${id}`)
    if(!job||job.id!==id||job.status!=='submitted'||!signedTx)throw new ApiError(409,'Não existe envio pendente para repetir')
    await this.sync()
    if(this.job()?.status!=='submitted')return this.status()
    if(Date.now()>job.expires)throw new ApiError(409,'A validade acabou. Use Verificar rede para liberar uma nova preparação após um minuto')
    await this.provider!.submitTx(signedTx)
    return this.status()
  }
  async sync() {
    const job=this.job()
    if(!job||job.status==='confirmed'||job.status==='expired'||job.status==='failed'||!this.provider) return this.status()
    const status = await this.transactionStatus(job.tx_hash)
    if (status === 'failed') {
      this.store.db.run('UPDATE jobs SET status=? WHERE id=?', ['failed', job.id])
      return this.status()
    }
    if(status !== 'confirmed') {
      if(status === 'missing' && Date.now()>job.expires+60000) this.store.db.run('UPDATE jobs SET status=? WHERE id=?',['expired',job.id])
      return this.status()
    }
    const outputs=await this.provider.fetchUTxOs(job.tx_hash)
    if (job.kind === 'reference') {
      const matches = outputs.filter(utxo => isAnchorReference(utxo) &&
        deserializeAddress(utxo.output.address).pubKeyHash === job.owner)
      if (matches.length !== 1) throw new ApiError(409, 'A saída CIP-33 do validador Ajuri não foi encontrada')
      const [utxo] = matches
      this.store.db.transaction(() => {
        this.store.set('chain-script-reference', JSON.stringify({ ...utxo.input, address: utxo.output.address }))
        this.store.db.run('UPDATE jobs SET status=? WHERE id=?', ['confirmed', job.id])
      })()
      return this.status()
    }
    const matches=outputs.filter(u=>u.output.address===anchorAddress(this.network))
    if(matches.length!==1)throw new ApiError(409,'Transação sem saída canônica única')
    const anchor=this.decode(matches[0])
    if(anchor.ownerKeyHash!==job.owner||anchor.campaignId!=='aurora-biblioteca'||anchor.sequence!==BigInt(job.sequence)||anchor.lastEventHash!==job.event_hash)throw new ApiError(409,'Datum da transação não confere com o evento')
    this.store.db.transaction(()=>{this.store.db.run('UPDATE jobs SET status=? WHERE id=?',['confirmed',job.id]);this.store.db.run('UPDATE events SET tx_hash=? WHERE sequence=?',[job.tx_hash,job.sequence]);this.store.set('chain-utxo',`${matches[0].input.txHash}#${matches[0].input.outputIndex}`)})()
    return this.status()
  }

  async transactionStatus(hash: string): Promise<'missing' | 'awaiting' | 'confirmed' | 'failed'> {
    const response = await fetch(`https://cardano-${this.network}.blockfrost.io/api/v0/txs/${hash}`, {
      headers: { project_id: this.key! },
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 404) return 'missing'
    if (response.status === 403) throw new ApiError(502, `A Blockfrost recusou a chave. Configure uma chave ${networkName(this.network)} válida no servidor.`)
    if (!response.ok) throw new ApiError(502, 'O provedor Cardano não respondeu à consulta. Tente novamente.')
    const info = await response.json() as { block?: string; valid_contract?: boolean }
    if (info.valid_contract === false) return 'failed'
    return info.block ? 'confirmed' : 'awaiting'
  }
}
