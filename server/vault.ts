import { deserializeDatum, resolveTxHash, serializeData, type UTxO } from '@meshsdk/core'
import { deserializeTx } from '@meshsdk/core-cst'
import { outputKey, paymentAddress, readOutputRefs, signedByWallet } from './walletInputs'
import type { Blockchain } from './blockchain'
import { ApiError, date, type Store } from './store'
import { buildVaultTx, paymentDestination, vaultDatum, vaultScript, type VaultDatum } from './vaultTransactions'
import { isSupportAction, vaultActions, vaultAmount, type VaultAction, type VaultArea, type VaultDraft, type VaultReceipt, type VaultStatus } from '../src/domain/vault'

type OutRef = UTxO['input']
type Draft = VaultDraft & { signer: string; txHash: string; datum?: VaultDatum; role?: 'organizer' | 'community' }
type Pending = Omit<Draft, 'unsignedTx' | 'feeLovelace'> & { signedTx: string }
type WalletAccess = { signer: string; area: VaultArea }

function checkWalletAccess(intent: Draft | Pending, access?: WalletAccess) {
  if (!access) return
  if (intent.signer !== access.signer || intent.role) {
    throw new ApiError(403, 'Entre com a carteira que preparou esta etapa.')
  }
  if (isSupportAction(intent.action) !== (access.area === 'support')) {
    throw new ApiError(403, 'Abra a área correspondente para realizar esta ação.')
  }
  if (access.area === 'review' && intent.action !== 'community') throw new ApiError(403, 'Este acesso é reservado à segunda aprovação.')
}
type Progress = {
  receipts: VaultReceipt[]
  reference?: OutRef & { address: string }
  current?: OutRef
  datum?: VaultDatum
  pending?: Pending
  notice?: string
}
const duration = 7 * 24 * 60 * 60 * 1000
const validity = 5 * 60 * 1000
const hex = /^(?:[0-9a-f]{2})+$/i

export function walletIdentity(raw: unknown) {
  try {
    if (typeof raw !== 'string' || raw.length > 230) throw new Error()
    const { address, credential } = paymentAddress(raw)
    return { address, signer: credential.hash.toString() }
  } catch {
    throw new ApiError(400, 'Use um endereço de pagamento da rede Cardano indicada no Ajuri.')
  }
}

function sameRef(a: OutRef, b: OutRef) {
  return a.txHash === b.txHash && a.outputIndex === b.outputIndex
}

function isFunding(utxo: UTxO) {
  return utxo.output.amount.length === 1 && utxo.output.amount[0].unit === 'lovelace'
    && utxo.output.amount[0].quantity === String(vaultAmount * 1_000_000)
}

export class CampaignVault {
  private readonly drafts = new Map<string, Draft>()
  private readonly config: { organizer: string; community: string; script: ReturnType<typeof vaultScript> } | null
  private busy = false
  private refreshInFlight: Promise<VaultStatus> | null = null
  private lastRead?: { status: VaultStatus; time: number }
  private readonly storeKey: string

  constructor(private readonly store: Store, private readonly chain: Blockchain, organizerAddress?: string, communityAddress?: string, private readonly campaignId?: string) {
    if (organizerAddress && communityAddress) {
      const { signer: organizer } = walletIdentity(organizerAddress)
      const { signer: community } = walletIdentity(communityAddress)
      if (organizer === community) throw new Error('O cofre exige duas carteiras com chaves de pagamento diferentes.')
      this.config = { organizer, community, script: vaultScript(organizer, community, campaignId) }
    } else {
      this.config = null
    }
    this.storeKey = campaignId
      ? `vault-v2-${chain.network}-${campaignId}`
      : `vault-v1-${chain.network}-${this.config?.script.hash ?? 'unconfigured'}`
    this.recordDonorBadge(this.progress())
  }

  private recordDonorBadge(progress: Progress, releasedAt?: string) {
    if (progress.receipts.at(-1)?.action !== 'release' || !progress.datum?.supporter) return
    const campaign = this.campaignId ?? 'aurora-biblioteca'
    const title = this.campaignId ? this.store.createdCampaign(campaign)?.title : 'Biblioteca do Jardim Aurora'
    if (title) this.store.db.run(
      'INSERT OR IGNORE INTO donor_badges(campaign,network,supporter,title,earned_at,released_at) VALUES(?,?,?,?,?,?)',
      [campaign, this.chain.network, progress.datum.supporter, title, releasedAt ?? date(), releasedAt ?? null],
    )
  }

  private progress(): Progress {
    return JSON.parse(this.store.get(this.storeKey) ?? '{"receipts":[]}') as Progress
  }

  hasPendingRelease() {
    return this.progress().pending?.action === 'release'
  }

  private save(progress: Progress) {
    this.store.set(this.storeKey, JSON.stringify(progress))
    this.lastRead = undefined
  }

  private next(progress: Progress, now = Date.now()): VaultAction | null {
    if (!this.config || !this.chain.provider || progress.pending) return null
    if (progress.current && progress.datum && now > progress.datum.refundAfter + 3000) return 'refund'
    switch (progress.receipts.at(-1)?.action) {
      case undefined: return 'reference'
      case 'reference': return 'fund'
      case 'fund': return 'organizer'
      case 'organizer': return 'community'
      case 'community': return 'release'
      default: return null
    }
  }

  private async sync() {
    const progress = this.progress()
    const pending = progress.pending
    if (!pending || !this.chain.provider || !this.config) return progress
    const status = await this.chain.transactionStatus(pending.txHash)
    if (status !== 'confirmed') {
      const expired = status === 'missing' && Date.now() > pending.expiresAt + 60_000
      if ((expired || status === 'failed') && this.progress().pending?.id === pending.id) {
        delete progress.pending
        progress.notice = expired
          ? 'O envio anterior expirou sem confirmação. Você pode tentar novamente.'
          : 'A Cardano não concluiu a operação anterior. Confira a carteira antes de tentar novamente.'
        this.save(progress)
      }
      return this.progress()
    }

    const { script } = this.config
    const outputs = await this.chain.provider.fetchUTxOs(pending.txHash)
    if (pending.action === 'reference') {
      const found = outputs.find(utxo => utxo.output.scriptHash === script.hash && utxo.output.scriptRef)
      if (!found) throw new ApiError(502, 'A referência do contrato ainda não está disponível na consulta à Cardano.')
      progress.reference = { ...found.input, address: found.output.address }
    } else if (pending.action === 'release' || pending.action === 'refund') {
      const recipient = pending.action === 'release' ? script.destination : paymentDestination(pending.datum!.supporter)
      if (!outputs.some(utxo => utxo.output.address === recipient && isFunding(utxo))) {
        throw new ApiError(502, 'A saída de pagamento ainda não está disponível na consulta à Cardano.')
      }
      delete progress.current
    } else {
      const found = outputs.find(utxo => utxo.output.address === script.address && isFunding(utxo)
        && utxo.output.plutusData && serializeData(deserializeDatum(utxo.output.plutusData), 'JSON') === serializeData(vaultDatum(pending.datum!)))
      if (!found) throw new ApiError(502, 'O saldo do contrato ainda não está disponível na consulta à Cardano.')
      progress.current = found.input
      progress.datum = pending.datum
    }
    if (this.progress().pending?.id === pending.id) {
      progress.receipts.push({ action: pending.action, txHash: pending.txHash })
      delete progress.pending
      this.store.db.transaction(() => {
        this.save(progress)
        if (pending.action === 'release') this.recordDonorBadge(progress, date())
        if (this.campaignId && pending.action === 'reference') this.store.activateCampaign(this.campaignId)
      })()
    }
    return this.progress()
  }

  async status(): Promise<VaultStatus> {
    if (this.lastRead && Date.now() - this.lastRead.time < 5000) return this.lastRead.status
    if (!this.refreshInFlight) {
      this.refreshInFlight = this.readStatus().finally(() => { this.refreshInFlight = null })
    }
    return this.refreshInFlight
  }

  private async readStatus(): Promise<VaultStatus> {
    const progress = await this.sync()
    const script = this.config?.script
    let balance: number | null = 0
    if (script && this.chain.provider && progress.current) {
      const outputs = await this.chain.provider.fetchAddressUTxOs(script.address)
      balance = outputs.some(utxo => sameRef(utxo.input, progress.current!) && isFunding(utxo)) ? vaultAmount : null
    }
    const status = {
      network: this.chain.network,
      available: !!script && !!this.chain.provider,
      address: script?.address ?? null,
      destination: script?.destination ?? null,
      balance,
      refundAfter: progress.current ? progress.datum?.refundAfter ?? null : null,
      receipts: progress.receipts,
      pending: progress.pending ? { id: progress.pending.id, demo: Boolean(progress.pending.role), action: progress.pending.action, txHash: progress.pending.txHash } : null,
      notice: progress.notice,
      next: balance === null ? null : this.next(progress),
    }
    this.lastRead = { status, time: Date.now() }
    return status
  }

  async prepare(body: Record<string, unknown>, role?: Draft['role']): Promise<VaultDraft> {
    const provider = this.chain.provider
    if (!provider || !this.config) throw new ApiError(503, 'As carteiras responsáveis pelo cofre ainda precisam ser configuradas.')
    const { organizer, community, script } = this.config
    const { address, signer } = walletIdentity(body.address)
    const action = body.action as VaultAction
    if (!vaultActions.includes(action)) throw new ApiError(400, 'Escolha uma ação válida do cofre.')
    const progress = await this.sync()
    if (this.next(progress) !== action) throw new ApiError(409, 'O cofre mudou. Atualize o andamento antes de continuar.')
    const expected = action === 'refund' ? progress.datum?.supporter : action === 'community' ? community : organizer
    if (action !== 'fund' && signer !== expected) {
      const role = action === 'refund' ? 'de quem fez o depósito' : action === 'community' ? 'da pessoa representante da comunidade' : 'do Coletivo Aurora'
      throw new ApiError(403, `Conecte a carteira ${role} para esta etapa.`)
    }
    const inputs = readOutputRefs(body.utxos)
    const collateralRefs = readOutputRefs(body.collateral)
    const now = Date.now()
    for (const [id, draft] of this.drafts) {
      if (draft.expiresAt < now) this.drafts.delete(id)
    }
    if (this.drafts.size >= 32) throw new ApiError(429, 'Há muitas operações em revisão. Aguarde alguns instantes.')
    const inputKeys = new Set(inputs.map(outputKey))
    const collateralKeys = new Set(collateralRefs.map(outputKey))
    const hashes = new Set([...inputs, ...collateralRefs].map(ref => ref.txHash))
    const outputs = await Promise.all(Array.from(hashes, hash => provider.fetchUTxOs(hash)))
    const owned = outputs.flat().filter(utxo => {
      const key = outputKey(utxo.input)
      return (inputKeys.has(key) || collateralKeys.has(key))
        && !utxo.output.scriptRef && walletIdentity(utxo.output.address).signer === signer
    })
    const utxos = owned.filter(utxo => inputKeys.has(outputKey(utxo.input)))
    const collateral = owned.find(utxo => utxo.output.amount.length === 1 && utxo.output.amount[0].unit === 'lovelace'
      && (collateralKeys.has(outputKey(utxo.input)) || utxo.output.amount[0].quantity === '5000000'))
    const [current, reference] = await Promise.all([
      progress.current ? provider.fetchAddressUTxOs(script.address).then(items => items.find(item => sameRef(item.input, progress.current!))) : undefined,
      progress.reference && progress.current ? provider.fetchAddressUTxOs(progress.reference.address).then(items => items.find(item => sameRef(item.input, progress.reference!) && item.output.scriptHash === script.hash)) : undefined,
    ])
    const datum = progress.datum ? {
      ...progress.datum,
      stage: (action === 'organizer' ? 1 : action === 'community' ? 2 : progress.datum.stage) as VaultDatum['stage'],
    } : action === 'fund' ? { supporter: signer, refundAfter: now + duration, stage: 0 as const } : undefined
    const expiresAt = datum && action !== 'refund' ? Math.min(now + validity, datum.refundAfter - 2000) : now + validity
    if (expiresAt <= now + 1000) throw new ApiError(409, 'O prazo de aprovação terminou. O reembolso fica disponível em instantes.')
    let unsignedTx: string
    try {
      unsignedTx = await buildVaultTx({ action, signer, address, network: this.chain.network, provider, script, utxos, collateral, expiresAt, datum, current, reference })
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError(409, 'Não foi possível preparar a transação. Confira o saldo, a garantia e se a carteira está na mesma rede do Ajuri.')
    }
    const draft = { id: crypto.randomUUID(), action, signer, txHash: resolveTxHash(unsignedTx), datum, role,
      unsignedTx, feeLovelace: deserializeTx(unsignedTx).body().fee().toString(), expiresAt }
    this.drafts.set(draft.id, draft)
    return { id: draft.id, action, unsignedTx, feeLovelace: draft.feeLovelace, expiresAt }
  }

  demoDraft(id: unknown) {
    const draft = typeof id === 'string' ? this.drafts.get(id) : undefined
    if (!draft?.role || draft.expiresAt <= Date.now()) throw new ApiError(409, 'Prepare a etapa novamente.')
    return { role: draft.role, unsignedTx: draft.unsignedTx }
  }

  demoPending(id: unknown) {
    const pending = this.progress().pending
    return Boolean(pending?.role && pending.id === id && pending.expiresAt > Date.now())
  }

  async submit(body: Record<string, unknown>, access?: WalletAccess) {
    if (this.busy) throw new ApiError(409, 'Já existe um envio em andamento.')
    this.busy = true
    try {
      const provider = this.chain.provider
      if (!provider) throw new ApiError(503, 'A Cardano está indisponível.')
      const progress = await this.sync()
      if (progress.pending && body.id === progress.pending.id && Date.now() < progress.pending.expiresAt) {
        checkWalletAccess(progress.pending, access)
        return await this.send(progress.pending)
      }
      const draft = typeof body.id === 'string' ? this.drafts.get(body.id) : undefined
      if (!draft || draft.expiresAt < Date.now() || this.next(progress) !== draft.action) {
        throw new ApiError(409, 'Esta revisão perdeu a validade. Atualize o cofre e prepare novamente.')
      }
      checkWalletAccess(draft, access)
      if (typeof body.witnesses !== 'string' || body.witnesses.length > 40000 || !hex.test(body.witnesses)) {
        throw new ApiError(400, 'Assinatura da carteira inválida.')
      }
      const signedTx = signedByWallet(draft.unsignedTx, body.witnesses, draft.txHash, draft.signer)
      const { unsignedTx: _, feeLovelace: __, ...intent } = draft
      const pending = { ...intent, signedTx }
      this.save({ ...progress, pending, notice: undefined })
      this.drafts.clear()
      return await this.send(pending)
    } finally {
      this.busy = false
    }
  }

  private async send(pending: Pending): Promise<VaultReceipt> {
    try {
      const hash = await this.chain.provider!.submitTx(pending.signedTx)
      if (hash !== pending.txHash) throw new Error()
    } catch {
      throw new ApiError(502, 'A rede ainda não confirmou o envio. Acompanhe o andamento antes de tentar outra operação.')
    }
    return { action: pending.action, txHash: pending.txHash }
  }
}
