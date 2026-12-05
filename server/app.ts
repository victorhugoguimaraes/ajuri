import { createAccountSessions } from './accountSessions'
import { clearWalletCookies, cookieToken, newToken, walletCookies } from './authCookies'
import { deserializeAddress } from '@meshsdk/core'
import { toTxUnspentOutput, deserializeTx } from '@meshsdk/core-cst'
import { Store, ApiError, cents, text, sha256 } from './store'
import { money } from '../src/domain/finance'
import { Blockchain } from './blockchain'
import { isSupportAction } from '../src/domain/vault'
import { findExampleProject } from '../src/domain/exampleProjects'

import type { LocalPreviewWallet } from './localWallet'
import { CampaignVault } from './vault'
import { ExpenseVault } from './expenseVault'
import { ExpenseRecords } from './expenseRecords'
import { selectPanels } from './expenseSelection'
import { paymentAddress, verifyPaymentSignature, readOutputRefs, signedByWallet } from './walletInputs'
import { readJsonObject } from './requestBody'
import { readCampaignInput, readPhoto } from './campaignPhoto'
import { addComment, comments, saveProfile } from './community'
import { DonorBadges } from './donorBadges'
import { badgeNotifications, linkBadgeWallet, markBadgeNotificationsSeen, updateAchievements } from './achievements'
import { reconcileCampaignVaultsOnce } from './reconcileCampaignVaults'
import { createAdaQuoteReader } from './adaQuote'
import { LibraryDonations } from './libraryDonations'
type WalletLogin = { address: string; message: string | null }

export function createApi(store: Store, chain: Blockchain, password: string, origin = 'http://localhost:5173', localWallet?:LocalPreviewWallet, vault?: CampaignVault, vaultDemo?: Record<'organizer' | 'community', LocalPreviewWallet>, syncCampaignsInBackground = false, badgeIssuer?: LocalPreviewWallet, libraryAddress?: () => Promise<string>) {
  const badges = new DonorBadges(store, chain, badgeIssuer)
  const readAdaQuote = createAdaQuoteReader()
  const libraryDonations = libraryAddress && new LibraryDonations(store, chain, libraryAddress, readAdaQuote)
  const accounts = createAccountSessions(store, password, origin)
  const campaignVaults = new Map<string, CampaignVault>()
  const expenseVaults = new Map<string, ExpenseVault>()
  const expenseRecords = new ExpenseRecords(store)

  function getExpenseVault(id: string, settings: NonNullable<ReturnType<Store['campaignVaultSettings']>>) {
    if (settings.version !== 2 || !settings.organizer) throw new ApiError(409, 'Configure a carteira responsável pelo cofre.')
    if (settings.network !== chain.network) throw new ApiError(409, 'O cofre foi configurado em outra rede Cardano.')
    let instance = expenseVaults.get(id)
    if (!instance) {
      instance = new ExpenseVault(store, chain, id, settings.organizer, expenseRecords)
      expenseVaults.set(id, instance)
    }
    return instance
  }

  function getCampaignVault(id: string, settings: NonNullable<ReturnType<Store['campaignVaultSettings']>>) {
    if (!settings.organizer || !settings.community) throw new ApiError(409, 'Defina as duas carteiras para configurar o cofre.')
    if (settings.network !== chain.network) throw new ApiError(409, 'O cofre foi configurado em outra rede Cardano.')
    let instance = campaignVaults.get(id)
    if (!instance) {
      instance = new CampaignVault(store, chain, settings.organizer, settings.community, id)
      campaignVaults.set(id, instance)
    }
    return instance
  }
  if (syncCampaignsInBackground && chain.provider) {
    let syncing = false
    setInterval(async () => {
      if (syncing) return
      syncing = true
      try {
        await reconcileCampaignVaultsOnce({ store, chain, vault, getCampaignVault })
        for (const pending of store.pendingExpenseVaults(chain.network)) {
          const settings = store.campaignVaultSettings(pending.id)
          if (!settings) continue
          try { await getExpenseVault(pending.id, settings).status() }
          catch (error) { console.error('Reconciliação do cofre de despesas:', error instanceof Error ? error.message : 'falha') }
        }
      } finally {
        syncing = false
      }
    }, 15000).unref()
  }
  const walletCookie = (name: string, token: string, seconds: number) => walletCookies(name, token, seconds, origin)
  const vaultLogin = (req: Request, accountToken: string | null) => store.db.query(
    'SELECT address FROM vault_logins WHERE token=? AND expires>? AND message IS NULL AND account_token IS ?',
  ).get(cookieToken(req, 'ajuri_vault_session'), Date.now(), accountToken) as WalletLogin | null
  return async (req:Request):Promise<Response> => {
    const url=new URL(req.url),path=url.pathname
    const json = (data: unknown, status = 200, headers: HeadersInit = {}) => {
      const result = new Headers(headers)
      result.set('Cache-Control', 'no-store')
      return Response.json(data, { status, headers: result })
    }
    try {
      const mutation=req.method!=='GET'
      if(mutation&&req.headers.get('origin')!==origin)throw new ApiError(403,'Origem da solicitação não autorizada')
      const current = accounts.session(req)
      const user = current?.account_id === null ? current : null
      const accountToken = current?.token ?? null
      if(path==='/api/health')return json({ok:true,network:chain.network,providerConfigured:!!chain.provider})
      if (path === '/api/ada-quote' && req.method === 'GET') {
        const quote = await readAdaQuote()
        return quote ? json(quote) : json({ error: 'A cotação de ADA está indisponível agora.' }, 503)
      }
      if (path === '/api/library-donations' && req.method === 'GET') {
        if (!libraryDonations) throw new ApiError(503, 'As doações da Biblioteca estão indisponíveis.')
        return json(await libraryDonations.status(vaultLogin(req, accountToken)?.address))
      }
      if (req.method === 'POST' && (path === '/api/library-donations/prepare' || path === '/api/library-donations/submit')) {
        if (!libraryDonations) throw new ApiError(503, 'As doações da Biblioteca estão indisponíveis.')
        const body = await readJsonObject(req)
        return json(path.endsWith('/prepare') ? await libraryDonations.prepare(body) : await libraryDonations.submit(body))
      }
      if(path==='/api/state'&&req.method==='GET')return json({...store.snapshot('administrator'),account:accounts.publicAccount(current),session:{authenticated:!!user,walletAddress:user?.wallet||null,signingMode:user?.wallet?user.mode:null,localWalletAvailable:!!localWallet},blockchain:chain.status()})
      if(path==='/api/audit'&&req.method==='GET')return json({events:store.events()})
      const badgeClaim = path.match(/^\/api\/badges\/(aurora-biblioteca|[a-f0-9-]{36}|conquista-[a-f0-9-]{36})\/claim$/)
      const readingBadges = path === '/api/badges' && req.method === 'GET'
      const readingNotifications = path === '/api/badge-notifications' && req.method === 'GET'
      const markingNotifications = path === '/api/badge-notifications/read' && req.method === 'POST'
      if (readingBadges || readingNotifications || markingNotifications || (badgeClaim && req.method === 'POST')) {
        const account = accounts.publicAccount(current)
        if (!account) throw new ApiError(401, 'Entre na sua conta para ver seus badges.')
        const login = vaultLogin(req, accountToken)
        const wallet = login ? paymentAddress(login.address) : null
        const signer = wallet?.credential.hash.toString() ?? null
        if (signer) linkBadgeWallet(store, chain.network, account.username, signer)
        updateAchievements(store, chain.network, account.username)
        if (markingNotifications) {
          const { ids } = await readJsonObject(req)
          if (!Array.isArray(ids) || ids.length > 20 || !ids.every(id => typeof id === 'string' && id.length <= 50)) {
            throw new ApiError(400, 'Selecione as notificações que deseja marcar como lidas.')
          }
          markBadgeNotificationsSeen(store, chain.network, account.username, ids)
        }
        if (readingNotifications || markingNotifications) return json(badgeNotifications(store, chain.network, account.username))
        if (badgeClaim) await badges.claim(badgeClaim[1], account.username, wallet)
        return json(badges.list(account.username, signer))
      }
      const avatarRoute = path.match(/^\/api\/profiles\/([a-z0-9_.-]+)\/avatar$/)
      if (avatarRoute && req.method === 'GET') {
        const row = store.db.query<{ avatar: Uint8Array }, [string]>(
          'SELECT avatar FROM account_profiles WHERE username=? AND avatar IS NOT NULL',
        ).get(avatarRoute[1])
        if (!row) throw new ApiError(404, 'Foto não encontrada.')
        return new Response(new Uint8Array(row.avatar).buffer, { headers: {
          'Content-Type': 'image/webp', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
        } })
      }
      const commentRoute = path.match(/^\/api\/campaigns\/([a-z0-9-]{1,36})\/comments$/)
      if (commentRoute && (req.method === 'GET' || req.method === 'POST')) {
        const campaign = commentRoute[1]
        if (campaign !== 'aurora-biblioteca' && !findExampleProject(campaign) && store.campaignVaultSettings(campaign)?.status !== 'active') {
          throw new ApiError(404, 'Campanha não encontrada.')
        }
        if (req.method === 'POST') {
          const account = accounts.publicAccount(current)
          if (!account) throw new ApiError(401, 'Entre na sua conta para comentar.')
          addComment(store, campaign, account.username, (await readJsonObject(req)).body)
          return json(comments(store, campaign, Number.MAX_SAFE_INTEGER), 201)
        }
        const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER)
        if (!Number.isSafeInteger(before) || before < 1) throw new ApiError(400, 'Página inválida.')
        return json(comments(store, campaign, before))
      }
      if (path === '/api/campaigns' && req.method === 'GET') return json(store.createdCampaigns())
      if (path === '/api/campaigns' && req.method === 'POST') {
        if (!current) throw new ApiError(401, 'Entre ou crie uma conta para publicar uma campanha.')
        const { fields, photo } = await readCampaignInput(req)
        return json(store.createCampaign(fields, current.account_id, photo), 201)
      }
      if (path === '/api/campaigns/mine' && req.method === 'GET') {
        if (!current) throw new ApiError(401, 'Entre para ver suas campanhas.')
        return json(store.createdCampaigns(current.account_id))
      }
      const campaignPhotoRoute = path.match(/^\/api\/campaigns\/([a-f0-9-]{36})\/photo$/)
      if (campaignPhotoRoute && req.method === 'GET') {
        const id = campaignPhotoRoute[1]
        const settings = store.campaignVaultSettings(id)
        if (!settings || settings.status !== 'active' && (!current || settings.owner !== current.account_id)) throw new ApiError(404, 'Foto não encontrada.')
        const photo = store.campaignPhoto(id)
        if (!photo) throw new ApiError(404, 'Foto não encontrada.')
        return new Response(new Uint8Array(photo).buffer, { headers: { 'Content-Type':'image/webp', 'X-Content-Type-Options':'nosniff', 'Cache-Control':'private, no-store' } })
      }
      const campaignRoute = path.match(/^\/api\/campaigns\/([a-f0-9-]{36})(\/manage)?$/)
      if (campaignRoute && req.method === 'GET') {
        const [, id, management] = campaignRoute
        const settings = store.campaignVaultSettings(id)
        if (!settings) throw new ApiError(404, 'Campanha não encontrada.')
        if (management) {
          if (!current || settings.owner !== current.account_id) throw new ApiError(404, 'Campanha não encontrada na sua conta.')
          return json({ ...store.createdCampaign(id), vaultConfigured: Boolean(settings.organizer) })
        }
        if (settings.status === 'draft' && settings.organizer && settings.network === chain.network) {
          if (settings.version === 2) await getExpenseVault(id, settings).status()
          else await getCampaignVault(id, settings).status()
        }
        const campaign = store.createdCampaign(id)
        if (!campaign || campaign.status !== 'active') throw new ApiError(404, 'Campanha ainda não foi publicada.')
        return json(campaign)
      }
      const expenseVaultRoute = path.match(/^\/api\/expense-vault\/campaigns\/([a-f0-9-]{36})(?:\/(configure|reset|prepare|submit))?$/)
      if (expenseVaultRoute) {
        const [, id, action] = expenseVaultRoute
        const settings = store.campaignVaultSettings(id)
        const owner = Boolean(current && settings?.owner === current.account_id)
        if (!settings || settings.version !== 2 || settings.status === 'draft' && !owner) throw new ApiError(404, 'Campanha não encontrada.')
        const login = vaultLogin(req, accountToken)
        if (action === 'configure' && req.method === 'POST') {
          if (!owner || !current) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
          if (!chain.provider) throw new ApiError(503, 'Configure o provedor da Cardano.')
          if (!login) throw new ApiError(401, 'Conecte sua carteira.')
          if (settings.organizer && settings.organizer !== login.address) {
            const previous = await getExpenseVault(id, settings).status()
            if (previous.opened || previous.pending || previous.receipts.length) {
              throw new ApiError(409, 'A carteira responsável não pode ser trocada depois da publicação na Cardano.')
            }
            store.replaceExpenseVaultOrganizer(id, current.account_id, settings.organizer, login.address, chain.network)
            expenseVaults.delete(id)
          } else {
            store.configureExpenseVault(id, current.account_id, login.address, chain.network)
          }
          return json({ ok: true })
        }
        if (action === 'reset' && req.method === 'POST') {
          if (!owner || !current || settings.status !== 'draft') throw new ApiError(403, 'Só a conta responsável pode desvincular um rascunho.')
          if (!settings.organizer) return json({ ok: true })
          const previous = await getExpenseVault(id, settings).status()
          if (previous.opened || previous.pending || previous.receipts.length) {
            throw new ApiError(409, 'O cofre já tem uma transação publicada ou pendente na Cardano.')
          }
          store.clearExpenseVaultOrganizer(id, current.account_id, settings.organizer)
          expenseVaults.delete(id)
          return json({ ok: true })
        }
        if (!action && req.method === 'GET') {
          if (!settings.organizer) return json({ network: chain.network, available: Boolean(chain.provider), address: '', balance: 0,
            opened: false, configured: false, owner, organizerAddress: null, walletAddress: login?.address ?? null, receipts: [], pending: null, datum: null })
          const status = await getExpenseVault(id, settings).status()
          return json({ ...status, configured: true, owner, organizerAddress: settings.organizer, walletAddress: login?.address ?? null,
            walletSigner: login ? paymentAddress(login.address).credential.hash.toString() : null })
        }
        if (!action || req.method !== 'POST') throw new ApiError(404, 'Operação de cofre não encontrada.')
        if (!login) throw new ApiError(401, 'Conecte sua carteira.')
        const body = await readJsonObject(req)
        if (action === 'prepare') {
          const kind = typeof body.action === 'object' && body.action !== null ? (body.action as { kind?: unknown }).kind : undefined
          if (kind === 'reference' || kind === 'open' || kind === 'propose' || kind === 'replace' || kind === 'pay' || kind === 'close' || kind === 'reject') {
            if (!owner) throw new ApiError(403, 'Esta operação pertence à conta responsável pela campanha.')
          } else if (kind === 'vote') {
            if (!current) throw new ApiError(401, 'Entre na sua conta para votar.')
          } else if (kind !== 'deposit' && kind !== 'claim') throw new ApiError(400, 'Ação do cofre inválida.')
          if (settings.status !== 'active' && kind !== 'reference' && kind !== 'open') throw new ApiError(409, 'Aguarde a ativação da campanha.')
          if (kind === 'propose') {
            const expenseId = text(body.expenseId, 'Despesa', 36)
            const record = expenseRecords.get(expenseId)
            const draw = expenseRecords.draw(expenseId)
            if (!record || record.campaignId !== id || !draw) throw new ApiError(404, 'Despesa não encontrada.')
            const block = await chain.blockAt(draw.nextBlock)
            const panels = expenseRecords.confirmDraw(expenseId, block.hash)
            body.action = { kind: 'propose', expense: {
              proofHash: record.budgetHash, amount: record.amountLovelace,
              recipient: paymentAddress(record.supplier).credential.hash.toString(),
              first: panels.first, second: panels.second, ballots: [], deadline: Date.now() + 48 * 3600_000,
            } }
          }
          if (kind === 'replace') {
            const status = await getExpenseVault(id, settings).status()
            const active = status.datum?.active
            const old = (body.action as { old?: unknown }).old
            if (!active || !status.activeExpenseId || typeof old !== 'string' || Date.now() <= active.deadline + 2000
              || active.ballots.some(ballot => ballot.voter === old)) throw new ApiError(409, 'Aguarde o fim do prazo para substituir quem não votou.')
            const replacement = expenseRecords.replacement(status.activeExpenseId,
              { first: active.first, second: active.second }, old)
            body.action = { kind: 'replace', old, replacement, newDeadline: Date.now() + 48 * 3600_000 }
          }
          return json(await getExpenseVault(id, settings).prepare({ ...body, address: login.address }))
        }
        return json(await getExpenseVault(id, settings).submit(body, paymentAddress(login.address).credential.hash.toString()))
      }
      const expenseDocumentRoute = path.match(/^\/api\/expense-vault\/expenses\/([a-f0-9-]{36})\/(budget|photo|receipt)$/)
      if (expenseDocumentRoute && req.method === 'GET') {
        const [, expenseId, kind] = expenseDocumentRoute
        const record = expenseRecords.get(expenseId)
        if (!record || store.campaignVaultSettings(record.campaignId)?.status !== 'active') throw new ApiError(404, 'Documento não encontrado.')
        if (kind === 'photo' && !record.hasPhoto) throw new ApiError(404, 'Foto não encontrada.')
        const document = expenseRecords.document(expenseId, kind === 'receipt' ? 'receipt' : 'budget')
        if (!document?.bytes || !document.mime) throw new ApiError(404, 'Documento não encontrado.')
        return new Response(new Uint8Array(document.bytes).buffer, { headers: {
          'Content-Type': document.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline', 'Cache-Control': 'no-store',
        } })
      }
      const expenseDataRoute = path.match(/^\/api\/expense-vault\/campaigns\/([a-f0-9-]{36})\/(join|expenses|receipt|draw)$/)
      if (expenseDataRoute) {
        const [, id, action] = expenseDataRoute
        const settings = store.campaignVaultSettings(id)
        const owner = Boolean(current && settings?.owner === current.account_id)
        if (!settings || settings.version !== 2 || settings.status !== 'active') throw new ApiError(404, 'Campanha não encontrada.')
        if (action === 'expenses' && req.method === 'GET') return json(expenseRecords.list(id).map(record => ({
          ...record, draw: expenseRecords.draw(record.id),
        })))
        if (action === 'join' && req.method === 'POST') {
          if (!current || current.account_id === null) throw new ApiError(401, 'Entre com uma conta de participante para se inscrever na votação.')
          const login = vaultLogin(req, accountToken)
          if (!login) throw new ApiError(401, 'Conecte sua carteira para participar.')
          const signer = paymentAddress(login.address).credential.hash.toString()
          const status = await getExpenseVault(id, settings).status()
          if (!status.datum?.donations.some(donation => donation.donor === signer && donation.amount > 0)) {
            throw new ApiError(403, 'Faça uma doação para entrar no sorteio das votações desta campanha.')
          }
          store.joinCampaign(id, current.account_id, signer)
          return json({ ok: true })
        }
        if (action === 'expenses' && req.method === 'POST') {
          if (!owner || !current) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
          const form = await req.formData()
          const entered = form.get('amountBrl')
          const amountCents = cents(typeof entered === 'string' && /^\d+(?:[.,]\d{1,2})?$/.test(entered.trim())
            ? Number(entered.trim().replace(',', '.')) : NaN)
          const campaign = store.createdCampaign(id)
          if (!campaign) throw new ApiError(404, 'Campanha não encontrada.')
          if (amountCents > cents(campaign.goal)) throw new ApiError(400, `O valor da despesa deve ser de até ${money(campaign.goal)}, a meta da campanha.`)
          const description = text(form.get('description'), 'Descrição', 300)
          const supplier = text(form.get('supplier'), 'Carteira do fornecedor', 230)
          const file = form.get('photo')
          if (file !== null && (!(file instanceof File) || !['image/jpeg', 'image/png'].includes(file.type) || file.size > 5_000_000)) {
            throw new ApiError(400, 'Envie uma foto JPEG ou PNG de até 5 MB.')
          }
          const photo = file instanceof File ? { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type } : undefined
          const quote = await readAdaQuote()
          if (!quote) throw new ApiError(503, 'A cotação de ADA está indisponível. Tente registrar a despesa novamente em instantes.')
          const amountLovelace = Math.round(amountCents / 100 / quote.brlPerAda * 1_000_000)
          if (!Number.isSafeInteger(amountLovelace) || amountLovelace <= 0) throw new ApiError(400, 'O valor em reais não pôde ser convertido em tADA.')
          const record = expenseRecords.create(id, current.account_id, { description, amountLovelace, amountCents, supplier, photo })
          return json(record, 201)
        }
        if (action === 'draw' && req.method === 'POST') {
          if (!owner || !current) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
          const body = await readJsonObject(req)
          const expenseId = text(body.expenseId, 'Despesa', 36)
          const record = expenseRecords.get(expenseId)
          if (!record || record.campaignId !== id || record.status !== 'draft') throw new ApiError(404, 'Proposta disponível para sorteio não encontrada.')
          const existing = expenseRecords.draw(expenseId)
          if (existing) return json(existing)
          const status = await getExpenseVault(id, settings).status()
          if (status.pending || status.datum?.active || status.datum?.closed) throw new ApiError(409, 'O cofre precisa estar disponível para abrir uma votação.')
          const supplier = paymentAddress(record.supplier).credential.hash.toString()
          const donations = status.datum?.donations ?? []
          const candidates = store.campaignParticipants(id).map(person => ({ account: person.account, wallet: person.wallet,
            donated: donations.filter(donation => donation.donor === person.wallet).reduce((sum, donation) => sum + donation.amount, 0),
            history: Boolean(person.history), active: Boolean(person.active) }))
            .filter(person => person.active && person.donated > 0 && person.wallet !== supplier)
          try { selectPanels(candidates, '0'.repeat(64), expenseId) }
          catch { throw new ApiError(409, 'São necessários dois grupos com pelo menos três doadores inscritos em cada um, sem contar o fornecedor.') }
          const block = await chain.latestBlock()
          return json(expenseRecords.saveDraw(expenseId, candidates, block.height + 1), 201)
        }
        if (action === 'receipt' && req.method === 'POST') {
          if (!owner || !current) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
          const form = await req.formData()
          const file = form.get('receipt')
          if (!(file instanceof File)) throw new ApiError(400, 'Anexe o comprovante final.')
          const expenseId = text(form.get('expenseId'), 'Despesa', 36)
          const record = expenseRecords.get(expenseId)
          if (!record || record.campaignId !== id) throw new ApiError(404, 'Despesa não encontrada.')
          return json(expenseRecords.attachReceipt(expenseId, current.account_id, new Uint8Array(await file.arrayBuffer()), file.type))
        }
      }
      const campaignVaultRoute = path.match(/^\/api\/vault\/campaigns\/([a-f0-9-]{36})(?:\/(configure|(?:(?:manage|review)\/)?(?:prepare|submit)))?$/)
      if (campaignVaultRoute) {
        const [, id, action] = campaignVaultRoute
        const settings = store.campaignVaultSettings(id)
        if (settings?.version === 2) throw new ApiError(404, 'Cofre antigo não encontrado para esta campanha.')
        const owner = current && settings?.owner === current.account_id
        if (!settings || settings.status === 'draft' && !owner) throw new ApiError(404, 'Campanha não encontrada.')
        const login = vaultLogin(req, accountToken)
        if (action === 'configure' && req.method === 'POST') {
          if (!owner || !current) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
          if (!chain.provider) throw new ApiError(503, 'Configure o provedor Cardano para ativar o cofre.')
          if (!login) throw new ApiError(401, 'Conecte sua carteira antes de configurar o cofre.')
          const body = await readJsonObject(req)
          const { address, credential } = paymentAddress(text(body.communityAddress, 'Endereço da segunda carteira', 230))
          if (credential.hash === paymentAddress(login.address).credential.hash) {
            throw new ApiError(400, 'Use duas carteiras com chaves de pagamento diferentes.')
          }
          store.configureCampaignVault(id, current.account_id, login.address, address, chain.network)
          return json({ ok: true })
        }
        if (!action && req.method === 'GET') {
          const status = await getCampaignVault(id, settings).status()
          return json({ ...status, walletAddress: login?.address ?? null })
        }
        if (!action || req.method !== 'POST') throw new ApiError(404, 'Operação de cofre não encontrada.')
        const area = action.startsWith('manage/') ? 'management' : action.startsWith('review/') ? 'review' : 'support'
        if (area === 'management' && !owner) throw new ApiError(403, 'Entre com a conta responsável pela campanha.')
        if (area === 'review' && !current) throw new ApiError(401, 'Entre na sua conta para aprovar.')
        if (area !== 'management' && settings.status !== 'active') throw new ApiError(409, 'Aguarde a ativação da campanha na Cardano.')
        if (!login) throw new ApiError(401, 'Entre com sua carteira para continuar.')
        const instance = getCampaignVault(id, settings)
        const body = await readJsonObject(req)
        if (action.endsWith('prepare')) {
          if ((area === 'support') !== isSupportAction(body.action) || area === 'review' && body.action !== 'community') {
            throw new ApiError(403, 'Esta ação pertence a outra área da campanha.')
          }
          return json(await instance.prepare({ ...body, address: login.address }))
        }
        const signer = paymentAddress(login.address).credential.hash.toString()
        return json(await instance.submit(body, { signer, area }))
      }
      if (path === '/api/vault/wallet/session' && req.method === 'GET') {
        return json({ walletAddress: vaultLogin(req, accountToken)?.address ?? null })
      }
      if (vault && path === '/api/vault' && req.method === 'GET') {
        return json({ ...await vault.status(), demoAvailable: !!user && !!vaultDemo, walletAddress: vaultLogin(req, accountToken)?.address ?? null })
      }
      if (path === '/api/vault/wallet/challenge' && req.method === 'POST') {
        const body = await readJsonObject(req)
        const { address } = paymentAddress(text(body.address, 'Endereço', 300))
        const now = Date.now()
        const expires = now + 300_000
        const token = newToken()
        const purpose = accountToken ? '\nA carteira também pode ser vinculada à sua conta para receber NFTs de conquistas.' : ''
        const message = `Entrar no cofre do Ajuri (rede ${chain.network})${purpose}\nSite: ${origin}\nCarteira: ${address}\nCódigo único: ${crypto.randomUUID()}\nValidade: ${new Date(expires).toISOString()}`
        store.db.run('DELETE FROM vault_logins WHERE expires<=? OR (token=? AND message IS NOT NULL)', [now, cookieToken(req, 'ajuri_vault_challenge')])
        store.db.run('INSERT INTO vault_logins(token,address,message,expires,account_token) VALUES(?,?,?,?,?)', [sha256(token), address, message, expires, accountToken])
        return json({ message }, 200, walletCookie('ajuri_vault_challenge', token, 300))
      }
      if (path === '/api/vault/wallet/verify' && req.method === 'POST') {
        const body = await readJsonObject(req)
        const challenge = store.db.query(
          'SELECT address,message FROM vault_logins WHERE token=? AND expires>? AND message IS NOT NULL AND account_token IS ?',
        ).get(cookieToken(req, 'ajuri_vault_challenge'), Date.now(), accountToken) as WalletLogin | null
        if (!challenge?.message || !await verifyPaymentSignature(challenge.message, challenge.address, body.signature)) {
          store.db.run('DELETE FROM vault_logins WHERE token=? AND message IS NOT NULL', [cookieToken(req, 'ajuri_vault_challenge')])
          throw new ApiError(401, 'Não foi possível confirmar a carteira. Entre novamente.')
        }
        const token = newToken()
        store.db.transaction(() => {
          const consumed = store.db.run('DELETE FROM vault_logins WHERE token=? AND expires>? AND message IS NOT NULL AND account_token IS ?', [cookieToken(req, 'ajuri_vault_challenge'), Date.now(), accountToken])
          if (!consumed.changes) throw new ApiError(401, 'Este pedido expirou ou foi cancelado. Conecte a carteira novamente.')
          if (accountToken && !store.db.query('SELECT 1 FROM sessions WHERE token=? AND expires>?').get(accountToken, Date.now())) {
            throw new ApiError(401, 'Sua sessão terminou. Entre novamente antes de conectar a carteira.')
          }
          store.db.run('DELETE FROM vault_logins WHERE token=? AND message IS NULL', [cookieToken(req, 'ajuri_vault_session')])
          store.db.run('INSERT INTO vault_logins(token,address,expires,account_token) VALUES(?,?,?,?)', [sha256(token), challenge.address, Date.now() + 8 * 3600_000, accountToken])
          const account = accounts.publicAccount(current)
          if (account) linkBadgeWallet(store, chain.network, account.username, paymentAddress(challenge.address).credential.hash.toString())
        })()
        return json({ address: challenge.address }, 200, walletCookie('ajuri_vault_session', token, 28800))
      }
      if (path === '/api/vault/wallet/logout' && req.method === 'POST') {
        store.db.run('DELETE FROM vault_logins WHERE token IN (?, ?)', [cookieToken(req, 'ajuri_vault_session'), cookieToken(req, 'ajuri_vault_challenge')])
        return json({ ok: true }, 200, clearWalletCookies(new Headers(), origin))
      }
      if (vault && /^\/api\/vault\/(?:manage\/)?(?:prepare|submit)$/.test(path) && req.method === 'POST') {
        const management = path.startsWith('/api/vault/manage/')
        if (management && !user) throw new ApiError(401, 'Entre no painel de gestão para continuar.')
        const login = vaultLogin(req, accountToken)
        if (!login) throw new ApiError(401, 'Entre com sua carteira para continuar.')
        const body = await readJsonObject(req)
        if (path.endsWith('/prepare')) {
          if (isSupportAction(body.action) === management) throw new ApiError(403, 'Abra a área correspondente para realizar esta ação.')
          return json(await vault.prepare({ ...body, address: login.address }))
        }
        const { credential } = paymentAddress(login.address)
        return json(await vault.submit(body, { signer: credential.hash.toString(), area: management ? 'management' : 'support' }))
      }
      if (path === '/api/login' && req.method === 'POST') {
        return json({ ok: true }, 200, await accounts.login(req, current))
      }
      if (path === '/api/register' && req.method === 'POST') {
        return json({ ok: true }, 201, await accounts.register(req, current))
      }
      if (path === '/api/profile' && req.method === 'POST') {
        const account = accounts.publicAccount(current)
        if (!current || !account) throw new ApiError(401, 'Entre na sua conta para salvar as configurações.')
        const multipart = req.headers.get('content-type')?.startsWith('multipart/form-data')
        let form: FormData | undefined
        if (multipart) {
          try { form = await req.formData() } catch { throw new ApiError(400, 'Não foi possível ler a foto de perfil.') }
        }
        const body = form ? Object.fromEntries(form) : await readJsonObject(req)
        const name = text(body.name, 'Nome', 80)
        const nickname = body.nickname === undefined ? undefined
          : typeof body.nickname === 'string' && !body.nickname.trim() ? '' : text(body.nickname, 'Apelido', 40)
        const photo = form ? await readPhoto(form.get('avatar'), 384, 384) : null
        saveProfile(store, account, current.account_id, name, nickname, photo, body.removeAvatar === 'yes')
        return json({ ok: true })
      }
      if (path === '/api/account/password' && req.method === 'POST') {
        return json({ ok: true }, 200, await accounts.changePassword(req, current))
      }
      if (path === '/api/logout' && req.method === 'POST') {
        return json({ ok: true }, 200, accounts.logout(req, current))
      }
      if(!user)throw new ApiError(401,'Entre como administrador para alterar registros')
      if (vault && vaultDemo && path === '/api/vault/demo/wallets' && req.method === 'GET') {
        const wallets = await Promise.all(Object.entries(vaultDemo).map(async ([role, local]) => {
          const wallet = await local.get()
          return { role, address: await wallet.getChangeAddress() }
        }))
        return json(wallets)
      }
      if (vault && vaultDemo && path === '/api/vault/demo/prepare' && req.method === 'POST') {
        const body = await readJsonObject(req)
        const role = body.action === 'community' ? 'community' : 'organizer'
        const wallet = await vaultDemo[role].get()
        const usesScript = body.action !== 'fund' && body.action !== 'reference'
        const [address, utxos] = await Promise.all([wallet.getChangeAddress(), wallet.getUtxos()])
        const collateral = usesScript ? await wallet.getCollateral() : []
        return json(await vault.prepare({
          action: body.action, address,
          utxos: utxos.map(u => toTxUnspentOutput(u).toCbor()),
          collateral: collateral.map(u => toTxUnspentOutput(u).toCbor()),
        }, role))
      }
      if (vault && vaultDemo && path === '/api/vault/demo/submit' && req.method === 'POST') {
        const body = await readJsonObject(req)
        if (vault.demoPending(body.id)) return json(await vault.submit({ id: body.id }))
        const draft = vault.demoDraft(body.id)
        const wallet = await vaultDemo[draft.role].get()
        const signed = await wallet.signTx(draft.unsignedTx)
        return json(await vault.submit({ id: body.id, witnesses: deserializeTx(signed).witnessSet().toCbor() }))
      }
      if(path==='/api/wallet/local'&&req.method==='POST') {
        if(!localWallet)throw new ApiError(404,'Carteira local não habilitada')
        const wallet=await localWallet.get(),address=await wallet.getChangeAddress()
        const utxos=await wallet.getUtxos(),balance=utxos.reduce((sum,u)=>sum+Number(u.output.amount.find(a=>a.unit==='lovelace')?.quantity||0),0)/1e6
        store.db.run("UPDATE sessions SET wallet=?,mode='local' WHERE token=?",[address,user.token])
        return json({address,balance,network:chain.network,signingMode:'local'})
      }
      if(path==='/api/blockchain/prepare-local'&&req.method==='POST') {
        if(!localWallet||user.mode!=='local'||!user.wallet)throw new ApiError(403,'Ative a carteira local')
        const wallet=await localWallet.get()
        if(await wallet.getChangeAddress()!==user.wallet)throw new ApiError(403,'A carteira local não corresponde à sessão')
        await chain.sync()
        return json(await chain.prepare(user.wallet,(await wallet.getUtxos()).map(u=>u.input),(await wallet.getCollateral()).map(u=>u.input)))
      }
      if(path==='/api/blockchain/sign-local'&&req.method==='POST') {
        if(!localWallet||user.mode!=='local'||!user.wallet)throw new ApiError(403,'Ative a carteira local')
        const wallet=await localWallet.get(),body=await readJsonObject(req),job=chain.job()
        if(!job||job.id!==body.id||deserializeAddress(await wallet.getChangeAddress()).pubKeyHash!==job.owner)throw new ApiError(403,'Transação não pertence à carteira local')
        if(job.status!=='prepared')throw new ApiError(409,'A transação não aguarda assinatura')
        return json(await chain.submit(job.id,await wallet.signTx(job.unsigned_tx)))
      }
      if(path==='/api/wallet/challenge'&&req.method==='POST') {
        const body = await readJsonObject(req)
        const { address } = paymentAddress(text(body.address, 'Endereço', 300))
        const message=`Ajuri ${chain.network}\nOrigem: ${origin}\nCarteira: ${address}\nNonce: ${crypto.randomUUID()}\nValidade: ${new Date(Date.now()+300000).toISOString()}`
        store.db.run('INSERT INTO challenges VALUES(?,?,?,?) ON CONFLICT(token) DO UPDATE SET message=excluded.message,address=excluded.address,expires=excluded.expires',[user.token,message,address,Date.now()+300000]);return json({message,address})
      }
      if(path==='/api/wallet/verify'&&req.method==='POST') {
        const body=await readJsonObject(req),challenge=store.db.query('SELECT * FROM challenges WHERE token=?').get(user.token) as {message:string;address:string;expires:number}|null
        store.db.run('DELETE FROM challenges WHERE token=?',[user.token])
        if(!challenge||challenge.expires<Date.now())throw new ApiError(401,'Solicite um novo desafio de carteira')
        if(!await verifyPaymentSignature(challenge.message, challenge.address, body.signature))throw new ApiError(401,'Assinatura de carteira inválida. Conecte a extensão novamente.')
        store.db.run("UPDATE sessions SET wallet=?,mode='extension' WHERE token=?",[challenge.address,user.token]);return json({ok:true})
      }
      if(path==='/api/records'&&req.method==='POST') {const body=await readJsonObject(req);store.mutate(text(body.kind,'Operação'),body,'administrator');return json({ok:true},201)}
      if(path==='/api/blockchain/prepare'&&req.method==='POST') {
        if(!user.wallet)throw new ApiError(403,'Conecte e autentique sua carteira primeiro')
        const body = await readJsonObject(req)
        if (!Array.isArray(body.utxos) || body.utxos.length > 60 || !Array.isArray(body.collateral)) {
          throw new ApiError(400, 'Seleção de UTxOs inválida')
        }
        const inputs = readOutputRefs(body.utxos)
        const collateral = readOutputRefs(body.collateral, Infinity)
        await chain.sync()
        return json(await chain.prepare(user.wallet, inputs, collateral))
      }
      if(path==='/api/blockchain/submit'&&req.method==='POST') {
        if(!user.wallet)throw new ApiError(403,'Autentique a carteira')
        const job=chain.job();if(job&&job.owner!==deserializeAddress(user.wallet).pubKeyHash)throw new ApiError(403,'Responsável inválido')
        const body = await readJsonObject(req)
        if (!job || job.id !== body.id || typeof body.witnesses !== 'string' || body.witnesses.length > 200000) {
          throw new ApiError(400, 'Assinatura sem transação preparada')
        }
        // Only the validator spend requires the change-address key. Other inputs may use a different wallet key.
        const requiredSigner = job.kind === 'event' && job.sequence > 0 ? job.owner : undefined
        const signedTx = signedByWallet(job.unsigned_tx, body.witnesses, job.tx_hash, requiredSigner)
        return json(await chain.submit(job.id, signedTx))
      }
      if(path==='/api/blockchain/retry'&&req.method==='POST'){if(!user.wallet||deserializeAddress(user.wallet).pubKeyHash!==chain.job()?.owner)throw new ApiError(403,'Reconecte a carteira responsável');const body=await readJsonObject(req);return json(await chain.retry(text(body.id,'Transação')))}
      if(path==='/api/blockchain/sync'&&req.method==='POST')return json(await chain.sync())
      throw new ApiError(404,'Rota não encontrada')
    } catch(error) {
      if(error instanceof ApiError)return json({error:error.message},error.status)
      const message=error instanceof Error?error.message:'Falha'
      console.error('API:',process.env.BLOCKFROST_PROJECT_ID?message.replaceAll(process.env.BLOCKFROST_PROJECT_ID,'[credencial omitida]'):message)
      return json({error:'Algo deu errado ao concluir o pedido. Tente de novo em instantes.'},500)
    }
  }
}
