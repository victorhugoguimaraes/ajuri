import {afterEach,expect,test} from 'bun:test'
import sharp from 'sharp'
import {Store} from './store'
import {Blockchain} from './blockchain'
import {createApi} from './app'
import {campaignPhotoLimit} from '../src/domain/campaigns'
const stores:Store[]=[]
afterEach(()=>{for(const store of stores.splice(0))store.db.close()})
function fixture(){
 const store=new Store(':memory:');stores.push(store)
 const api=createApi(store,new Blockchain(store,''),'test-password')
 let cookie=''
 async function request(path:string,body?:unknown,anonymous=false){
  const headers:Record<string,string>={origin:'http://localhost:5173',cookie:anonymous?'':cookie}
  if(body!==undefined&&!(body instanceof FormData))headers['Content-Type']='application/json'
  const response=await api(new Request('http://localhost:3001/api'+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:body instanceof FormData?body:JSON.stringify(body)})}))
  if(response.headers.has('Set-Cookie'))cookie=response.headers.get('Set-Cookie')!.split(';')[0]
  return response
 }
 return {store,request}
}
function campaignForm(file:File){
 const form=new FormData()
 for(const [key,value] of Object.entries({id:crypto.randomUUID(),title:'Biblioteca com foto',place:'Jardim Aurora',category:'Educação',description:'Livros para o bairro.',goal:'5000'}))form.set(key,value)
 form.set('photo',file)
 return form
}

test('rascunho protege detalhe, capa e comentários até a ativação e converte a capa para WebP',async()=>{
 const {store,request}=fixture()
 await request('/register',{username:'fotografa',name:'Marina',password:'senha-de-teste-123'})
 const jpeg=await sharp({create:{width:160,height:90,channels:3,background:'#fa9819'}}).jpeg().toBuffer()
 const form=campaignForm(new File([new Uint8Array(jpeg)],'capa.jpg',{type:'image/jpeg'}))
 const created=await request('/campaigns',form)
 expect(created.status).toBe(201)
 const campaign=await created.json()
 const path=`/campaigns/${campaign.id}`
 expect(campaign.image).toBe(`/api/campaigns/${campaign.id}/photo`)
 const photo=await request(campaign.image.replace('/api',''))
 expect(photo.status).toBe(200)
 expect(photo.headers.get('Content-Type')).toBe('image/webp')
 const metadata=await sharp(await photo.arrayBuffer()).metadata()
 expect(metadata.format).toBe('webp')
 expect(metadata.exif).toBeUndefined()
 expect((await request(path+'/manage')).status).toBe(200)
 expect((await request(path)).status).toBe(404)
 expect((await request(path+'/comments')).status).toBe(404)
 expect((await request('/campaigns',form)).status).toBe(201)
 form.set('photo',new File([new Uint8Array(await sharp({create:{width:20,height:20,channels:3,background:'#000'}}).png().toBuffer())],'outro.png',{type:'image/png'}))
 expect((await request('/campaigns',form)).status).toBe(409)
 await request('/register',{username:'outrapessoa',name:'Outra pessoa',password:'senha-de-teste-123'})
 for (const anonymous of [true, false]) {
  expect(await (await request('/campaigns',undefined,anonymous)).json()).toEqual([])
  for (const endpoint of [path, path+'/manage', path+'/photo', path+'/comments']) {
   expect((await request(endpoint,undefined,anonymous)).status).toBe(404)
  }
  expect((await request(path+'/comments',{body:'Ainda é rascunho'},anonymous)).status).toBe(404)
 }
 expect(store.db.query('SELECT COUNT(*) AS total FROM campaign_comments WHERE campaign=?').get(campaign.id)).toEqual({total:0})

 // A confirmação da rede é exercitada em vault.test.ts.
 const owner=store.campaignVaultSettings(campaign.id)!.owner
 store.configureCampaignVault(campaign.id,owner,'carteira-titular','carteira-comunidade','preview')
 store.activateCampaign(campaign.id)
 const detail=await request(path,undefined,true)
 expect(detail.status).toBe(200)
 expect(await detail.json()).toMatchObject({id:campaign.id,status:'active',image:campaign.image})
 expect((await request(path+'/photo',undefined,true)).status).toBe(200)
 expect(await (await request('/campaigns',undefined,true)).json()).toMatchObject([{id:campaign.id,status:'active',image:campaign.image}])
 expect((await request(path+'/comments',{body:'Agora está pública'})).status).toBe(201)
 const comments=await request(path+'/comments',undefined,true)
 expect(comments.status).toBe(200)
 expect(await comments.json()).toMatchObject({items:[{body:'Agora está pública'}],next:null})
})

test('recusa fotos inválidas, SVG disfarçado e arquivos acima do limite sem criar campanha',async()=>{
 const {store,request}=fixture()
 await request('/register',{username:'criadora',name:'Marina',password:'senha-de-teste-123'})
 for(const file of [new File(['not a photo'],'foto.jpg',{type:'image/jpeg'}),new File(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'],'foto.jpg',{type:'image/jpeg'}),new File([new Uint8Array(campaignPhotoLimit+1)],'foto.jpg',{type:'image/jpeg'}),new File(['text'],'foto.txt',{type:'text/plain'})]){
  const response=await request('/campaigns',campaignForm(file))
  expect(response.status).toBe(400)
 }
 expect(store.createdCampaigns(null)).toHaveLength(0)
})

test('foto de perfil pode ser publicada, exibida nos comentários e removida', async () => {
  const { request } = fixture()
  await request('/register', { username:'vizinha', name:'Marina', password:'senha-de-teste-123' })
  const png = await sharp({ create:{ width:500, height:500, channels:3, background:'#fa9819' } }).png().toBuffer()
  const form = new FormData()
  form.set('name', 'Marina Lima')
  form.set('nickname', 'Mari')
  form.set('avatar', new File([new Uint8Array(png)], 'perfil.png', { type:'image/png' }))
  expect((await request('/profile', form)).status).toBe(200)
  const account = (await (await request('/state')).json()).account
  expect(account).toMatchObject({ name:'Marina Lima', nickname:'Mari' })
  const avatarPath = account.avatar.replace(/^\/api/, '')
  const avatar = await request(avatarPath, undefined, true)
  expect(avatar.headers.get('Content-Type')).toBe('image/webp')
  expect((await sharp(await avatar.arrayBuffer()).metadata()).width).toBe(384)
  const posted = await request('/campaigns/aurora-biblioteca/comments', { body:'Vamos apoiar!' })
  expect((await posted.json()).items[0].author.avatar).toBe(account.avatar)
  form.delete('avatar')
  form.set('removeAvatar', 'yes')
  expect((await request('/profile', form)).status).toBe(200)
  expect((await request(avatarPath, undefined, true)).status).toBe(404)
})
