import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store, canonical, sha256 } from './store'
import { Blockchain } from './blockchain'
import { createApi } from './app'
import { addComment } from './community'
import { hashPublicEvent } from '../src/cardano/anchor'
import { MeshWallet, serializeData, mConStr0 } from '@meshsdk/core'
import { Address } from '@meshsdk/core-cst'
import { paymentDestination } from './vaultTransactions'
const stores:Store[]=[]
afterEach(()=>{for(const s of stores.splice(0))s.db.close()})
function fixture() {
  const store=new Store(':memory:');stores.push(store)
  const chain=new Blockchain(store,'');const api=createApi(store,chain,'test-password')
  let cookie=''
  const request=async(path:string,body?:unknown,origin='http://localhost:5173')=>{
    const headers = new Headers({ origin, cookie })
    if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json')
    const response=await api(new Request('http://localhost:3001/api'+path,{method:body===undefined?'GET':'POST',headers,body:body instanceof FormData ? body : JSON.stringify(body)}))
    if(response.headers.has('Set-Cookie'))cookie=response.headers.get('Set-Cookie')!.split(';')[0]
    return {status:response.status,data:await response.json()}
  }
  return {store,chain,api,request,login:()=>request('/login',{username:'admin',password:'test-password'})}
}
describe('API persistente e autorização',()=>{
  test('comentários públicos usam os dados atualizados do autor e exigem conta para publicar', async () => {
    const { request } = fixture()
    const path = '/campaigns/aurora-biblioteca/comments'
    expect((await request(path, { body: 'Olá' })).status).toBe(401)
    await request('/register', { username:'marina', name:'Marina Lima', password:'senha-de-teste-123' })
    expect((await request(path, { body: '  ' })).status).toBe(400)
    expect((await request(path, { body: 'Gostei da biblioteca!', author: 'Outra pessoa' })).status).toBe(201)
    expect((await request(path, { body: 'Olá novamente' })).status).toBe(429)
    expect((await request('/profile', { name:'Marina Silva', nickname:'Mari' })).status).toBe(200)
    await request('/logout', {})
    expect((await request(path)).data.items).toMatchObject([{ body:'Gostei da biblioteca!', author:{ name:'Marina Silva', nickname:'Mari' } }])
    expect((await request(`/campaigns/${crypto.randomUUID()}/comments`)).status).toBe(404)
  })
  test('campanhas de exemplo recebem comentários em conversas independentes', async () => {
    const { request } = fixture()
    const path = '/campaigns/agua/comments'
    expect((await request(path)).data.items).toEqual([])
    expect((await request(path, { body: 'Como será o mutirão?' })).status).toBe(401)
    await request('/register', { username: 'visitante', name: 'Uma visitante', password: 'senha-de-teste-123' })
    expect((await request(path, { body: 'Como será o mutirão?' })).status).toBe(201)
    await request('/logout', {})
    expect((await request(path)).data.items).toMatchObject([{ body: 'Como será o mutirão?' }])
    expect((await request('/campaigns/energia/comments')).data.items).toEqual([])
    expect((await request('/campaigns/inexistente/comments')).status).toBe(404)
  })
  test('primeiro comentário gera uma única notificação, que só a própria conta pode marcar', async () => {
    const { request } = fixture()
    expect((await request('/badge-notifications')).status).toBe(401)
    await request('/register', { username:'vizinha', name:'Uma vizinha', password:'senha-de-teste-123' })
    expect((await request('/badge-notifications')).data).toEqual({ items: [], unread: 0 })
    await request('/campaigns/agua/comments', { body: 'Posso ajudar no mutirão?' })
    await request('/campaigns/energia/comments', { body: 'Gostei da oficina!' })
    const { items, unread } = (await request('/badge-notifications')).data
    expect(unread).toBe(1)
    expect(items).toMatchObject([{ kind: 'first_comment', seen: false }])
    expect((await request('/badges')).data.badges).toMatchObject([{ campaign: items[0].id, kind: 'first_comment', confirmed: false }])
    await request('/register', { username:'outra', name:'Outra pessoa', password:'senha-de-teste-123' })
    expect((await request('/badge-notifications/read', { ids: [items[0].id] })).data.unread).toBe(0)
    await request('/login', { username:'vizinha', password:'senha-de-teste-123' })
    expect((await request('/badge-notifications')).data.unread).toBe(1)
    expect((await request('/badge-notifications/read', { ids: [items[0].id] })).data).toMatchObject({ unread: 0, items: [{ seen: true }] })
  })
  test('rascunho exige conta e só aparece para quem criou a campanha', async () => {
    const f = fixture()
    const fields = { id: crypto.randomUUID(), title: 'Horta comunitária', place: 'Jardim Aurora', category: 'Outros', description: 'Cultivo e oficinas no bairro.', goal: 1200.50 }
    expect((await f.request('/campaigns', fields)).status).toBe(401)
    expect((await f.request('/campaigns/mine')).status).toBe(401)
    await f.request('/register', { username: 'organizadora', name: 'Marina Lima', password: 'senha-de-teste-123' })
    expect((await f.request('/campaigns', { ...fields, goal: -1 })).status).toBe(400)
    expect((await f.request('/campaigns', fields)).status).toBe(201)
    expect((await f.request('/campaigns', fields)).status).toBe(201)
    expect((await f.request('/campaigns/mine')).data).toEqual([{ ...fields, status: 'draft', vaultVersion: 2 }])
    expect((await f.request(`/campaigns/${fields.id}/manage`)).data).toMatchObject({ title: fields.title, vaultConfigured: false })
    await f.request('/register', { username: 'visitante', name: 'Daniel', password: 'senha-de-teste-123' })
    expect((await f.request('/campaigns/mine')).data).toEqual([])
    expect((await f.request(`/campaigns/${fields.id}/manage`)).status).toBe(404)
    expect((await f.request('/campaigns', fields)).status).toBe(409)
    await f.request('/logout', {})
    expect((await f.request('/campaigns')).data).toEqual([])
    expect((await f.request(`/campaigns/${fields.id}`)).status).toBe(404)
    expect(f.store.events()).toHaveLength(1)
  })
  test('campanha da conta administrativa pode vincular responsável do cofre novo', () => {
    const { store } = fixture()
    const id = crypto.randomUUID()
    store.createCampaign({ id, title: 'Teste', place: 'Manaus', category: 'Outros', description: 'Teste', goal: 100 }, null)
    store.configureExpenseVault(id, null, 'addr_test1responsavel', 'preprod')
    expect(store.campaignVaultSettings(id)).toMatchObject({ owner: null, version: 2, organizer: 'addr_test1responsavel', network: 'preprod' })
    store.replaceExpenseVaultOrganizer(id, null, 'addr_test1responsavel', 'addr_test1outra', 'preprod')
    expect(store.campaignVaultSettings(id)?.organizer).toBe('addr_test1outra')
    expect(() => store.replaceExpenseVaultOrganizer(id, null, 'addr_test1responsavel', 'addr_test1terceira', 'preprod')).toThrow('mudou')
  })
  test('desvincula responsável só antes da publicação do cofre', async () => {
    const f = fixture()
    await f.login()
    const id = crypto.randomUUID()
    const organizer = paymentDestination('1'.repeat(56))
    f.store.createCampaign({ id, title: 'Teste', place: 'Manaus', category: 'Outros', description: 'Teste', goal: 100 }, null)
    f.store.configureExpenseVault(id, null, organizer, 'preview')
    expect((await f.request(`/expense-vault/campaigns/${id}/reset`, {})).status).toBe(200)
    expect(f.store.campaignVaultSettings(id)?.organizer).toBeNull()
    f.store.configureExpenseVault(id, null, organizer, 'preview')
    f.store.set(`expense-vault-v1-preview-${id}`, JSON.stringify({ receipts: [{ action: 'reference', txHash: 'a'.repeat(64) }] }))
    expect((await f.request(`/expense-vault/campaigns/${id}/reset`, {})).status).toBe(409)
    expect(f.store.campaignVaultSettings(id)?.organizer).toBe(organizer)
  })
  test('publica despesa até a meta sem doadores e só exige doadores ao iniciar a votação', async () => {
    const quote = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ data: { currency: 'ADA', rates: { BRL: '2' } } }))
    try {
    const f = fixture()
    await f.login()
    const id = crypto.randomUUID()
    f.store.createCampaign({ id, title: 'Teste', place: 'Manaus', category: 'Outros', description: 'Teste', goal: 100.50 }, null)
    f.store.configureExpenseVault(id, null, paymentDestination('1'.repeat(56)), 'preview')
    f.store.activateCampaign(id)
    const form = new FormData()
    form.set('description', 'Compra planejada')
    form.set('supplier', paymentDestination('2'.repeat(56)))
    const route = `/expense-vault/campaigns/${id}/expenses`
    form.set('amountBrl', '100,51')
    const above = await f.request(route, form)
    expect(above.status).toBe(400)
    expect(above.data.error).toContain('100,50')
    form.set('amountBrl', '100,50')
    const photo = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64'))
    form.set('photo', new File([photo], 'despesa.png', { type: 'image/png' }))
    const atLimit = await f.request(route, form)
    expect(atLimit.status).toBe(201)
    expect(atLimit.data).toMatchObject({ amountCents: 10050, amountLovelace: 50_250_000, status: 'draft', hasPhoto: 1 })
    expect((await f.request(route)).data).toMatchObject([{ draw: null, hasPhoto: 1 }])
    const publishedPhoto = await f.api(new Request(`http://localhost:3001/api/expense-vault/expenses/${atLimit.data.id}/photo`))
    expect(publishedPhoto.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await publishedPhoto.arrayBuffer())).toEqual(photo)
    const draw = await f.request(`/expense-vault/campaigns/${id}/draw`, { expenseId: atLimit.data.id })
    expect(draw.status).toBe(409)
    expect(draw.data.error).toContain('três doadores')
    } finally { quote.mockRestore() }
  })
  test('pagina 41 comentários pelo ID e isola a campanha entre chamadas', async () => {
    const { store, request } = fixture()
    const path = '/campaigns/aurora-biblioteca/comments'
    const other = crypto.randomUUID()
    store.createCampaign({ id: other, title: 'Horta', place: 'Jardim Aurora', category: 'Outros', description: 'Horta comunitária', goal: 500 }, null)
    store.configureCampaignVault(other, null, 'carteira-titular', 'carteira-comunidade', 'preview')
    store.activateCampaign(other)
    const insert = store.db.query('INSERT INTO campaign_comments(campaign,username,body,created_at) VALUES(?,?,?,?)')
    const createdAt = '2026-11-26T12:00:00.000Z'
    for (let i = 1; i <= 41; i++) {
      insert.run('aurora-biblioteca', 'autora', `Comentário ${i}`, createdAt)
      insert.run(other, 'autora', `Outra campanha ${i}`, createdAt)
    }
    const first = await request(path)
    expect(first.status).toBe(200)
    expect(first.data.items).toHaveLength(20)
    expect(first.data.next).toBe(43)

    // Uma inserção recente não desloca as páginas que usam o cursor anterior.
    insert.run('aurora-biblioteca', 'autora', 'Comentário novo', createdAt)
    const second = await request(`${path}?before=${first.data.next}`)
    expect(second.status).toBe(200)
    expect(second.data.items).toHaveLength(20)
    expect(second.data.next).toBe(3)
    const last = await request(`${path}?before=${second.data.next}`)
    expect(last.status).toBe(200)
    expect(last.data.items).toHaveLength(1)
    expect(last.data.next).toBeNull()

    const all = [...first.data.items, ...second.data.items, ...last.data.items]
    expect(all.map(({ id, body }) => ({ id, body }))).toEqual(
      Array.from({ length: 41 }, (_, index) => ({ id: 81 - 2 * index, body: `Comentário ${41 - index}` })),
    )
    expect((await request(`/campaigns/${other}/comments`)).data.items[0]).toMatchObject({ id: 82, body: 'Outra campanha 41' })
    for (const invalid of ['0', '1.5', 'invalido']) {
      expect((await request(`${path}?before=${invalid}`)).status).toBe(400)
    }
  })
  test('valida metas de campanha e persiste valores válidos em centavos', async () => {
    const { request, store, login } = fixture()
    expect((await login()).status).toBe(200)
    const fields = { title: 'Horta comunitária', place: 'Jardim Aurora', category: 'Outros', description: 'Cultivo e oficinas no bairro.' }
    for (const goal of [0.00000001, 0.009, 0]) {
      const response = await request('/campaigns', { ...fields, id: crypto.randomUUID(), goal })
      expect(response.status).toBe(400)
      expect(response.data.error).toBe('Informe um valor positivo com até duas casas decimais')
    }
    expect((await request('/campaigns/mine')).data).toEqual([])

    for (const [goal, expectedCents] of [[0.01, 1], [1200.50, 120050], [0.03 - 0.02, 1]]) {
      const id = crypto.randomUUID()
      expect((await request('/campaigns', { ...fields, id, goal })).status).toBe(201)
      expect(store.db.query('SELECT goal_cents FROM created_campaigns WHERE id = ?').get(id)).toEqual({ goal_cents: expectedCents })
    }
  })
  test('cadastro cria um perfil separado da gestão e permite voltar à conta', async () => {
    const f = fixture()
    const fields = { username: 'Apoiadora', name: 'Marina Lima', password: 'senha-de-teste-123' }
    expect((await f.request('/register', { ...fields, username: 'ADMIN' })).status).toBe(409)
    expect((await f.request('/register', fields)).status).toBe(201)
    expect((await f.request('/state')).data.account).toEqual({ username: 'apoiadora', name: 'Marina Lima', canManage: false })
    expect((await f.request('/state')).data.session.authenticated).toBe(false)
    expect((await f.request('/records', { kind: 'confirm', id: 3 })).status).toBe(401)
    expect((await f.request('/register', fields)).status).toBe(409)
    expect((await f.request('/profile', { name: 'Marina L.' })).status).toBe(200)
    expect((await f.request('/logout', {})).status).toBe(200)
    expect((await f.request('/state')).data.account).toBeNull()
    expect((await f.request('/profile', { name: 'Marina' })).status).toBe(401)
    expect((await f.request('/login', fields)).status).toBe(200)
    expect((await f.request('/state')).data.account.name).toBe('Marina L.')
    await f.login()
    expect((await f.request('/state')).data.account).toMatchObject({ username: 'admin', canManage: true })
  })
  test('leitura pública, mutação bloqueada, origem rejeitada e logout revoga sessão',async()=>{
    const f=fixture();expect((await f.request('/state')).status).toBe(200)
    expect((await f.request('/records',{kind:'confirm',id:3})).status).toBe(401)
    expect((await f.request('/login',{username:'admin',password:'test-password'},'https://evil.example')).status).toBe(403)
    expect((await f.request('/login',{username:'admin',password:'wrong'})).status).toBe(401)
    expect((await f.request('/login',{username:'victor',password:'test-password'})).status).toBe(401)
    await f.login();expect((await f.request('/records',{kind:'confirm',id:3})).status).toBe(201)
    expect((await f.request('/records',{kind:'confirm',id:3})).status).toBe(409)
    await f.request('/logout',{});expect((await f.request('/records',{kind:'confirm',id:3})).status).toBe(401)
  })
  test('cria registros e rejeita valores inválidos sem produzir eventos parciais',async()=>{
    const f=fixture();await f.login()
    for(const amount of [0,0.00000001,-1,1.111,'100',10000001])expect((await f.request('/records',{kind:'expense',description:'Teste',amount})).status).toBe(400)
    expect(f.store.events()).toHaveLength(1)
    await f.request('/records',{kind:'contribution',label:'Apoio',amount:10.25})
    await f.request('/records',{kind:'expense',description:'Livro',amount:5.15})
    const {data}=await f.request('/state')
    expect(data.contributions.at(-1).amount).toBe(10.25);expect(data.contributions.at(-1).status).toBe('pending')
    expect(data.expenses.at(-1).amount).toBe(5.15);expect(data.events).toHaveLength(3)
  })
  test('proposta, apoio único e encerramento com resultado persistido',async()=>{
    const f=fixture();await f.login()
    await f.request('/records',{kind:'proposal',title:'Leitura',description:'Encontros semanais',amount:100})
    expect((await f.request('/records',{kind:'vote',id:3})).status).toBe(201)
    expect((await f.request('/records',{kind:'vote',id:3})).status).toBe(409)
    expect((await f.request('/records',{kind:'close-proposal',id:3})).status).toBe(201)
    expect((await f.request('/records',{kind:'vote',id:3})).status).toBe(409)
    const {data}=await f.request('/state');expect(data.proposals.at(-1).status).toBe('Encerrada');expect(data.votes).toEqual([3])
  })
  test('eventos têm serialização estável, hash público compatível e ligação com o anterior',async()=>{
    expect(canonical({b:2,a:1})).toBe(canonical({a:1,b:2}))
    const f=fixture();await f.login();await f.request('/records',{kind:'confirm',id:3})
    const events=f.store.events()
    for(const e of events) {
      expect(sha256(e.payload)).toBe(e.recordHash)
      expect(await hashPublicEvent({campaignId:'aurora-biblioteca',sequence:e.sequence,kind:e.kind as 'campaign-created',recordHash:e.recordHash})).toBe(e.eventHash)
    }
    expect(events[1].previousHash).toBe(events[0].eventHash)
    expect(sha256(events[1].payload+'alterado')).not.toBe(events[1].recordHash)
  })
  test('SQLite preserva dados após reabrir o banco',async()=>{
    const folder=mkdtempSync(join(tmpdir(),'ajuri-test-')),file=join(folder,'test.sqlite')
    const id=crypto.randomUUID(),photo=new Uint8Array([10,20,30])
    try {
      const a=new Store(file)
      try {
        a.mutate('expense',{description:'Teste',amount:1.23},'administrator')
        a.createCampaign({id,title:'Biblioteca',place:'Jardim Aurora',category:'Educação',description:'Livros para todos',goal:500},null,photo)
        addComment(a, 'aurora-biblioteca', 'autora', 'Como será a compra das estantes?')
      } finally { a.db.close() }
      const b=new Store(file)
      try {
        expect(b.snapshot('administrator').expenses.at(-1)?.amount).toBe(1.23)
        expect(b.events()).toHaveLength(2)
        expect(b.db.query('SELECT goal_cents, typeof(goal_cents) AS storage FROM created_campaigns WHERE id=?').get(id))
          .toEqual({ goal_cents: 50000, storage: 'integer' })
        expect(b.createdCampaign(id)).toMatchObject({ goal: 500, status: 'draft', image: `/api/campaigns/${id}/photo` })
        expect(Array.from(b.campaignPhoto(id)!)).toEqual([10,20,30])
        const api = createApi(b, new Blockchain(b, ''), 'test-password')
        const response = await api(new Request('http://localhost:3001/api/campaigns/aurora-biblioteca/comments'))
        expect(response.status).toBe(200)
        expect(await response.json()).toMatchObject({ items: [{ body: 'Como será a compra das estantes?' }], next: null })
      } finally { b.db.close() }
    } finally { rmSync(folder,{recursive:true}) }
  })
  test('assinatura CIP-8 real autentica carteira e desafio não pode ser reutilizado',async()=>{
    const f=fixture();await f.login()
    const wallet=new MeshWallet({networkId:0,key:{type:'mnemonic',words:MeshWallet.brew() as string[]}});await wallet.init()
    const address=await wallet.getChangeAddress()
    const challenge=await f.request('/wallet/challenge',{address})
    const signature=await wallet.signData(challenge.data.message,address)
    expect((await f.request('/wallet/verify',{signature})).status).toBe(200)
    expect((await f.request('/state')).data.session.walletAddress).toBe(address)
    expect((await f.request('/wallet/verify',{signature})).status).toBe(401)
    expect((await f.request('/blockchain/prepare', { utxos: ['00'], collateral: [] })).status).toBe(400)
    expect((await f.request('/blockchain/prepare', { utxos: [], collateral: [null] })).status).toBe(400)
    expect((await f.request('/blockchain/prepare',{utxos:[],collateral:[]})).status).toBe(503)
  })
  test('aceita endereço hexadecimal CIP-30 e recusa Mainnet e endereços inválidos', async () => {
    const f = fixture()
    await f.login()
    const words = MeshWallet.brew() as string[]
    const wallet = new MeshWallet({ networkId: 0, key: { type: 'mnemonic', words } })
    const mainnet = new MeshWallet({ networkId: 1, key: { type: 'mnemonic', words } })
    await Promise.all([wallet.init(), mainnet.init()])
    const address = await wallet.getChangeAddress()
    const rawAddress = Address.fromBech32(address).toBytes()
    const mainnetRaw = Address.fromBech32(await mainnet.getChangeAddress()).toBytes()

    const [rewardAddress] = await wallet.getRewardAddresses()
    for (const invalid of ['aa', 'addr_test1invalid', mainnetRaw, rewardAddress]) {
      expect((await f.request('/wallet/challenge', { address: invalid })).status).toBe(400)
    }
    const rejected = await f.request('/wallet/challenge', { address: rawAddress })
    expect(rejected.status).toBe(200)
    const stakeSignature = await wallet.signData(rejected.data.message, rewardAddress)
    expect((await f.request('/wallet/verify', { signature: stakeSignature })).status).toBe(401)

    const challenge = await f.request('/wallet/challenge', { address: rawAddress })
    expect(challenge.status).toBe(200)
    expect(challenge.data.address).toBe(address)
    const signature = await wallet.signData(challenge.data.message, address)
    expect((await f.request('/wallet/verify', { signature })).status).toBe(200)
    expect((await f.request('/state')).data.session).toMatchObject({ walletAddress: address, signingMode: 'extension' })
  })
  test('datum Aiken é decodificado sem confiar em dados fornecidos pelo cliente',()=>{
    const f=fixture(),owner='00'.repeat(28),hash='11'.repeat(32)
    const datum=serializeData(mConStr0([owner,Buffer.from('aurora-biblioteca').toString('hex'),2n,hash]))
    expect(f.chain.decode({input:{txHash:'22'.repeat(32),outputIndex:0},output:{address:'',amount:[],plutusData:datum}})).toEqual({ownerKeyHash:owner,campaignId:'aurora-biblioteca',sequence:2n,lastEventHash:hash})
  })
})

describe('carteira local e reconciliação Cardano',()=>{
  test('gera seed somente em arquivo privado, mantém o endereço ao reabrir e não a expõe na API',async()=>{
    const {LocalPreviewWallet}=await import('./localWallet')
    const {statSync,readFileSync}=await import('node:fs')
    const folder=mkdtempSync(join(tmpdir(),'ajuri-wallet-')),file=join(folder,'wallet.json')
    const store=new Store(':memory:');stores.push(store)
    const chain=new Blockchain(store,'')
    chain.provider={fetchAddressUTxOs:async()=>[]} as never
    const local=new LocalPreviewWallet(chain,file,false)
    const api=createApi(store,chain,'test-password','http://localhost:5173',local)
    const login=await api(new Request('http://localhost/api/login',{method:'POST',headers:{origin:'http://localhost:5173'},body:JSON.stringify({username:'admin',password:'test-password'})}))
    const cookie=login.headers.get('set-cookie')!.split(';')[0]
    const response=await api(new Request('http://localhost/api/wallet/local',{method:'POST',headers:{origin:'http://localhost:5173',cookie},body:'{}'}))
    const result=await response.json()
    expect(response.status).toBe(200);expect(result.address.startsWith('addr_test1')).toBe(true);expect(result.balance).toBe(0)
    expect(result.words).toBeUndefined();expect(result.seed).toBeUndefined()
    // POSIX mode bits do not represent Windows ACLs; keep this assertion on POSIX.
    if (process.platform !== 'win32') expect(statSync(file).mode&0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(file,'utf8')).words).toHaveLength(24)
    const again=await new LocalPreviewWallet(chain,file,false).get();expect(await again.getChangeAddress()).toBe(result.address)
    rmSync(folder,{recursive:true})
  })
  test('não confirma envio ausente da rede e confere datum antes de associar o evento',async()=>{
    const f=fixture(),owner='00'.repeat(28),event=f.store.events()[0],txHash='22'.repeat(32)
    let eventHash=event.eventHash
    f.store.db.run('INSERT INTO jobs(id,sequence,status,tx_hash,unsigned_tx,expires,event_hash,owner) VALUES(?,?,?,?,?,?,?,?)',['job',0,'submitted',txHash,'00',Date.now()+600000,event.eventHash,owner])
    f.chain.provider={fetchUTxOs:async()=>[{input:{txHash,outputIndex:1},output:{address:f.chain.status().scriptAddress,amount:[{unit:'lovelace',quantity:'2000000'}],plutusData:serializeData(mConStr0([owner,Buffer.from('aurora-biblioteca').toString('hex'),0n,eventHash]))}}]} as never
    const original=globalThis.fetch
    try {
      globalThis.fetch=(async()=>new Response('{}',{status:404})) as unknown as typeof fetch
      await f.chain.sync();expect(f.store.events()[0].txHash).toBeNull()
      globalThis.fetch=(async()=>Response.json({block:'test-block'})) as unknown as typeof fetch
      eventHash='99'.repeat(32);await expect(f.chain.sync()).rejects.toThrow('Datum da transação não confere');expect(f.store.events()[0].txHash).toBeNull()
      eventHash=event.eventHash;await f.chain.sync();expect(f.store.events()[0].txHash).toBe(txHash);expect(f.store.get('chain-utxo')).toBe(`${txHash}#1`)
    }finally{globalThis.fetch=original}
  })
  test('transação expirada só é liberada após consulta 404 à Preview',async()=>{
    const f=fixture(),event=f.store.events()[0]
    f.store.db.run('INSERT INTO jobs(id,sequence,status,tx_hash,unsigned_tx,expires,event_hash,owner) VALUES(?,?,?,?,?,?,?,?)',['expired',0,'submitted','22'.repeat(32),'00',Date.now()-120000,event.eventHash,'00'.repeat(28)])
    f.chain.provider={} as never
    const original=globalThis.fetch
    try {globalThis.fetch=(async()=>new Response('{}',{status:404})) as unknown as typeof fetch;await f.chain.sync();expect(f.chain.status().job?.status).toBe('expired');expect(f.store.events()[0].txHash).toBeNull()}finally{globalThis.fetch=original}
  })
})

test('publica a referência, cria o registro e monta a atualização CIP-33 sem gastar a referência',async()=>{
  const {DEFAULT_PROTOCOL_PARAMETERS,DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,DEFAULT_V3_COST_MODEL_LIST,resolveTxHash}=await import('@meshsdk/core')
  const f=fixture(),wallet=new MeshWallet({networkId:0,key:{type:'mnemonic',words:MeshWallet.brew() as string[]}})
  await wallet.init();const address=await wallet.getChangeAddress(),ref={txHash:'00'.repeat(32),outputIndex:0}
  const {deserializeTx}=await import('@meshsdk/core-cst')
  const {anchorScriptHash}=await import('../src/cardano/anchor')
  const {deserializeAddress}=await import('@meshsdk/core')
  const owner=deserializeAddress(address).pubKeyHash
  const funding={input:ref,output:{address,amount:[{unit:'lovelace',quantity:'20000000'}]}}
  const collateral={input:{txHash:'33'.repeat(32),outputIndex:0},output:{address,amount:[{unit:'lovelace',quantity:'5000000'}]}}
  let broadcasts=0
  const byTx=new Map<string,import('@meshsdk/core').UTxO[]>([[ref.txHash,[funding]],[collateral.input.txHash,[collateral]]])
  f.chain.provider={
    fetchUTxOs:async(hash:string)=>byTx.get(hash)??[],
    fetchAddressUTxOs:async(address:string)=>[...byTx.values()].flat().filter(u=>u.output.address===address),
    fetchProtocolParameters:async()=>DEFAULT_PROTOCOL_PARAMETERS,
    fetchCostModels:async()=>[DEFAULT_V1_COST_MODEL_LIST,DEFAULT_V2_COST_MODEL_LIST,DEFAULT_V3_COST_MODEL_LIST],
    evaluateTx:async()=>[{tag:'SPEND',index:0,budget:{mem:300000,steps:100000000}}],
    submitTx:async(tx:string)=>{broadcasts++;return resolveTxHash(tx)},
  } as never
  const prepared=await f.chain.prepare(address,[ref],[])
  expect(prepared.kind).toBe('reference')
  const publishedScript=deserializeTx(prepared.unsignedTx!).body().outputs()[0].scriptRef()!
  expect(publishedScript.hash().toString()).toBe(anchorScriptHash)
  const repeated=await f.chain.prepare(address,[ref],[])
  expect(repeated.id).toBe(prepared.id)
  const signed=await wallet.signTx(prepared.unsignedTx!)
  expect(resolveTxHash(signed)).toBe(prepared.txHash)
  await f.login()
  const challenge = await f.request('/wallet/challenge', { address })
  const signature = await wallet.signData(challenge.data.message, address)
  expect((await f.request('/wallet/verify', { signature })).status).toBe(200)
  const submit = (witnesses: string) => f.request('/blockchain/submit', { id: prepared.id, witnesses })
  expect((await submit('a0')).status).toBe(400)
  expect(f.chain.job()?.status).toBe('prepared')
  expect(broadcasts).toBe(0)
  expect((await submit(deserializeTx(signed).witnessSet().toCbor())).status).toBe(200)
  expect(broadcasts).toBe(1)
  expect(f.chain.status().job?.status).toBe('submitted')
  expect(f.store.events()[0].txHash).toBeNull()
  await expect(f.chain.prepare(address,[ref],[])).rejects.toThrow('Aguarde a confirmação')
  const library={input:{txHash:prepared.txHash,outputIndex:0},output:{address,amount:[{unit:'lovelace',quantity:'2000000'}],scriptRef:publishedScript.toCbor().toString(),scriptHash:anchorScriptHash}}
  byTx.set(prepared.txHash,[library])
  const original=globalThis.fetch
  globalThis.fetch=(async()=>Response.json({block:'test-block'})) as unknown as typeof fetch
  try {
    await f.chain.sync()
    expect(f.chain.status().reference?.txHash).toBe(prepared.txHash)
    expect(f.store.events()[0].txHash).toBeNull()
    const genesis=await f.chain.prepare(address,[ref,library.input],[])
    expect(genesis.kind).toBe('event')
    const anchor={input:{txHash:genesis.txHash,outputIndex:0},output:{
      address:f.chain.status().scriptAddress,amount:[{unit:'lovelace',quantity:'2000000'}],
      plutusData:serializeData(mConStr0([owner,Buffer.from('aurora-biblioteca').toString('hex'),0n,genesis.eventHash])),
    }}
    byTx.set(genesis.txHash,[anchor])
    await f.chain.sync()
    f.store.mutate('confirm',{id:3},'administrator')
    const update=await f.chain.prepare(address,[ref,library.input,collateral.input],[collateral.input])
    const tx=deserializeTx(update.unsignedTx!)
    expect(update.sequence).toBe(1)
    expect(tx.body().referenceInputs()?.values().map(input=>input.transactionId().toString())).toEqual([prepared.txHash])
    expect(tx.body().inputs().values().map(input=>input.transactionId().toString())).toContain(genesis.txHash)
    expect(tx.body().inputs().values().map(input=>input.transactionId().toString())).not.toContain(prepared.txHash)
    expect(tx.witnessSet().plutusV3Scripts()).toBeUndefined()
  } finally {
    globalThis.fetch=original
  }
})
