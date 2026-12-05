import { resolveTxHash, serializeData, type UTxO } from '@meshsdk/core'
import { deserializeTx } from '@meshsdk/core-cst'
import { ApiError, type Store } from './store'
import type { Blockchain } from './blockchain'
import { outputKey, readOutputRefs, signedByWallet } from './walletInputs'
import { walletIdentity } from './vault'
import { advanceExpenseVault, STATE_FLOOR } from './expenseVaultState'
import { buildExpenseTx, expenseDatum, expenseVaultScript, type ExpenseAction, type ExpenseTxAction, type ExpenseProposal,
  type ExpenseVaultDatum } from './expenseVaultTransactions'
import { paymentDestination } from './vaultTransactions'
import { ExpenseRecords } from './expenseRecords'

type OutRef = UTxO['input']
type Draft = {
  id: string; action: ExpenseTxAction; signer: string; txHash: string; unsignedTx: string
  feeLovelace: string; referenceReserveLovelace?: string; expiresAt: number; nextDatum?: ExpenseVaultDatum | null
  expectedBalance?: number; payment?: { recipient: string; amount: number }; stateRefund?: number
  recordId?: string
}
type Pending = Omit<Draft, 'unsignedTx' | 'feeLovelace'> & { signedTx: string }
type Receipt = { action: ExpenseTxAction['kind']; txHash: string }
type Progress = {
  receipts: Receipt[]
  reference?: OutRef & { address: string }
  current?: OutRef
  datum?: ExpenseVaultDatum
  pending?: Pending
  notice?: string
  scriptHash?: string
  activeExpenseId?: string
}
const validity = 5 * 60_000
const hex = /^(?:[a-f0-9]{2})+$/i
const initial: ExpenseVaultDatum = { donations: [], active: null, paid: 0, closed: false, closingBalance: 0, claimed: [] }
const signerHash = /^[a-f0-9]{56}$/i
const proofHash = /^[a-f0-9]{64}$/i

function validateAction(raw: unknown): ExpenseTxAction {
  if (!raw || typeof raw !== 'object') throw new ApiError(400, 'Ação do cofre inválida')
  const action = raw as Record<string, unknown>
  const key = (value: unknown) => typeof value === 'string' && signerHash.test(value)
  const positive = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
  switch (action.kind) {
    case 'reference': case 'open': case 'pay': case 'close': case 'reject': return { kind: action.kind }
    case 'deposit':
      if (!key(action.donor) || !positive(action.amount)) break
      return { kind: 'deposit', donor: action.donor as string, amount: action.amount as number }
    case 'vote':
      if (!key(action.voter) || typeof action.support !== 'boolean') break
      return { kind: 'vote', voter: action.voter as string, support: action.support }
    case 'claim':
      if (!key(action.donor)) break
      return { kind: 'claim', donor: action.donor as string }
    case 'replace':
      if (!key(action.old) || !key(action.replacement) || !positive(action.newDeadline)) break
      return { kind: 'replace', old: action.old as string, replacement: action.replacement as string, newDeadline: action.newDeadline as number }
    case 'propose': {
      const expense = action.expense as Record<string, unknown> | null
      if (!expense || typeof expense !== 'object' || typeof expense.proofHash !== 'string' || !proofHash.test(expense.proofHash)
        || !positive(expense.amount) || !key(expense.recipient) || !positive(expense.deadline)
        || !Array.isArray(expense.first) || !Array.isArray(expense.second) || !Array.isArray(expense.ballots)
        || expense.ballots.length || !expense.first.every(key) || !expense.second.every(key)) break
      return { kind: 'propose', expense: expense as ExpenseProposal }
    }
  }
  throw new ApiError(400, 'Ação do cofre inválida')
}

function sameRef(left: OutRef, right: OutRef) {
  return left.txHash === right.txHash && left.outputIndex === right.outputIndex
}
function amount(utxo: UTxO) {
  const value = Number(utxo.output.amount.find(item => item.unit === 'lovelace')?.quantity)
  if (!Number.isSafeInteger(value)) throw new ApiError(502, 'Saldo inválido na Cardano')
  return value
}
function paidTotal(outputs: UTxO[], recipient: string) {
  const address = paymentDestination(recipient)
  return outputs.filter(item => item.output.address === address).reduce((sum, item) => sum + amount(item), 0)
}
function providerStatus(error: unknown): number | undefined {
  if (typeof error !== 'string') return undefined
  try { return (JSON.parse(error) as { data?: { status_code?: number } }).data?.status_code }
  catch { return undefined }
}
function submissionRejection(error: unknown): string {
  let detail = ''
  if (typeof error === 'string') {
    try { detail = String((JSON.parse(error) as { data?: { message?: string } }).data?.message ?? '') }
    catch { detail = error }
  }
  if (/OutputTooSmallUTxO/i.test(detail)) return 'A Cardano recusou a transação: a saída do contrato precisa de mais tADA. Prepare uma nova transação.'
  if (/FeeTooSmallUTxO/i.test(detail)) return 'A Cardano recusou a taxa calculada. Atualize a página e prepare uma nova transação.'
  if (/OutsideValidityInterval|ExpiredUTxO/i.test(detail)) return 'O prazo desta transação terminou. Prepare uma nova transação.'
  if (/BadInputsUTxO/i.test(detail)) return 'Os fundos usados mudaram ou já foram gastos. Atualize a Lace e prepare uma nova transação.'
  if (/MissingVKeyWitnesses|InvalidWitnesses/i.test(detail)) return 'A assinatura da carteira foi recusada pela Cardano. Reconecte a carteira e prepare uma nova transação.'
  return 'A Cardano recusou esta transação. Atualize a página e prepare uma nova transação.'
}

export class ExpenseVault {
  private readonly script: ReturnType<typeof expenseVaultScript>
  private readonly organizer: string
  private readonly key: string
  private readonly drafts = new Map<string, Draft>()
  private busy = false

  constructor(private readonly store: Store, private readonly chain: Blockchain, private readonly campaignId: string, organizerAddress: string,
    private readonly records?: ExpenseRecords) {
    this.organizer = walletIdentity(organizerAddress).signer
    this.script = expenseVaultScript(campaignId, this.organizer)
    this.key = `expense-vault-v1-${chain.network}-${campaignId}`
  }

  private progress(): Progress {
    return JSON.parse(this.store.get(this.key) ?? '{"receipts":[]}') as Progress
  }

  private save(progress: Progress) {
    this.store.set(this.key, JSON.stringify({ ...progress, scriptHash: this.script.hash }))
  }

  private async sync(): Promise<Progress> {
    const progress = this.progress()
    const pending = progress.pending
    if (!pending || !this.chain.provider) return progress
    const status = await this.chain.transactionStatus(pending.txHash)
    if (status !== 'confirmed') {
      const expired = status === 'missing' && Date.now() > pending.expiresAt + 60_000
      if (expired || status === 'failed') {
        if (this.progress().pending?.id === pending.id) {
          delete progress.pending
          progress.notice = expired ? 'O envio expirou sem confirmação.' : 'A Cardano não concluiu a operação.'
          this.save(progress)
        }
      }
      return this.progress()
    }
    const outputs = await this.chain.provider.fetchUTxOs(pending.txHash)
    if (pending.action.kind === 'reference') {
      const found = outputs.find(item => item.output.scriptHash === this.script.hash && item.output.scriptRef)
      if (!found) throw new ApiError(502, 'Referência do contrato ainda não disponível na Cardano')
      progress.reference = { ...found.input, address: found.output.address }
    } else if (pending.nextDatum) {
      const expectedDatum = serializeData(expenseDatum(pending.nextDatum), 'Mesh')
      const found = outputs.find(item => item.output.address === this.script.address
        && amount(item) === pending.expectedBalance
        && item.output.plutusData?.toLowerCase() === expectedDatum)
      if (!found) throw new ApiError(502, 'Novo saldo do cofre ainda não disponível na Cardano')
      progress.current = found.input
      progress.datum = pending.nextDatum
    } else if (pending.action.kind === 'claim') {
      delete progress.current
    }
    if (pending.payment && paidTotal(outputs, pending.payment.recipient) < pending.payment.amount) {
      throw new ApiError(502, 'Pagamento ainda não disponível na consulta à Cardano')
    }
    if (pending.stateRefund && paidTotal(outputs, this.organizer)
      < pending.stateRefund + (pending.payment?.recipient === this.organizer ? pending.payment.amount : 0)) {
      throw new ApiError(502, 'Reserva de estado ainda não devolvida')
    }
    if (this.progress().pending?.id === pending.id) {
      if (pending.action.kind === 'propose' && pending.recordId) {
        this.records?.markVoting(pending.recordId)
        progress.activeExpenseId = pending.recordId
      }
      if (pending.action.kind === 'pay' && progress.activeExpenseId) {
        this.records?.confirmPayment(progress.activeExpenseId, pending.txHash)
        delete progress.activeExpenseId
      }
      if (pending.action.kind === 'reject' && progress.activeExpenseId) {
        this.records?.markRejected(progress.activeExpenseId)
        delete progress.activeExpenseId
      }
      progress.receipts.push({ action: pending.action.kind, txHash: pending.txHash })
      delete progress.pending
      this.save(progress)
      if (pending.action.kind === 'open') this.store.activateCampaign(this.campaignId)
    }
    return this.progress()
  }

  async status() {
    const progress = await this.sync()
    let balance: number | null = progress.current ? null : 0
    if (progress.current && this.chain.provider) {
      const outputs = await this.chain.provider.fetchAddressUTxOs(this.script.address)
      const current = outputs.find(item => sameRef(item.input, progress.current!))
      if (current) balance = amount(current)
    }
    return {
      network: this.chain.network,
      available: Boolean(this.chain.provider),
      address: this.script.address,
      organizer: this.organizer,
      balance,
      datum: progress.datum ?? null,
      receipts: progress.receipts,
      pending: progress.pending ? { id: progress.pending.id, action: progress.pending.action, txHash: progress.pending.txHash } : null,
      opened: Boolean(progress.current),
      notice: progress.notice,
      activeExpenseId: progress.activeExpenseId ?? null,
    }
  }

  async prepare(body: Record<string, unknown>) {
    const provider = this.chain.provider
    if (!provider) throw new ApiError(503, 'Configure o provedor da Cardano')
    const { address, signer } = walletIdentity(body.address)
    const action = validateAction(body.action)
    let recordId: string | undefined
    if (action.kind === 'propose') {
      recordId = typeof body.expenseId === 'string' ? body.expenseId : undefined
      const record = recordId ? this.records?.get(recordId) : undefined
      const draw = recordId ? this.records?.draw(recordId) : undefined
      if (!record || record.campaignId !== this.campaignId || record.status !== 'draft' || !draw?.first || !draw.second
        || record.budgetHash !== action.expense.proofHash || record.amountLovelace !== action.expense.amount
        || walletIdentity(record.supplier).signer !== action.expense.recipient
        || JSON.stringify(draw.first) !== JSON.stringify(action.expense.first)
        || JSON.stringify(draw.second) !== JSON.stringify(action.expense.second)
        || action.expense.deadline < Date.now() + 3600_000) {
        throw new ApiError(409, 'A despesa e o sorteio não correspondem à proposta registrada')
      }
    }
    const progress = await this.sync()
    if (progress.pending) throw new ApiError(409, 'Aguarde a confirmação da operação anterior')
    if (action.kind === 'vote' && (progress.datum?.active?.recipient === signer
      || !progress.datum?.donations.some(donation => donation.donor === signer && donation.amount > 0))) {
      throw new ApiError(403, 'Só doadores da campanha podem votar. O fornecedor não vota na própria despesa.')
    }
    if (action.kind === 'propose' && [...action.expense.first, ...action.expense.second].some(voter =>
      voter === action.expense.recipient || !progress.datum?.donations.some(donation => donation.donor === voter && donation.amount > 0))) {
      throw new ApiError(409, 'O sorteio precisa conter somente doadores elegíveis e excluir o fornecedor.')
    }
    if (action.kind === 'reference' && (progress.reference || progress.current) || action.kind === 'open' && progress.current) throw new ApiError(409, 'Etapa já concluída')
    if (action.kind === 'open' && !progress.reference) throw new ApiError(409, 'Publique o contrato antes de abrir o cofre')
    if (action.kind !== 'reference' && action.kind !== 'open' && !progress.current) throw new ApiError(409, 'Cofre ainda não aberto')
    const required = action.kind === 'deposit' || action.kind === 'claim' ? action.donor
      : action.kind === 'vote' ? action.voter : this.organizer
    if (required !== signer) throw new ApiError(403, 'Conecte a carteira que deve assinar esta operação')
    const refs = readOutputRefs(body.utxos)
    const collateralRefs = readOutputRefs(body.collateral)
    const inputKeys = new Set(refs.map(outputKey))
    const collateralKeys = new Set(collateralRefs.map(outputKey))
    const hashes = new Set([...refs, ...collateralRefs].map(ref => ref.txHash))
    const fetched = await Promise.allSettled([...hashes].map(hash => provider.fetchUTxOs(hash)))
    const missing = fetched.filter(result => result.status === 'rejected' && providerStatus(result.reason) === 404).length
    const unavailable = fetched.filter(result => result.status === 'rejected' && providerStatus(result.reason) !== 404)
    if (unavailable.some(result => result.status === 'rejected' && providerStatus(result.reason) === 429)) {
      throw new ApiError(503, 'A Blockfrost limitou as consultas por alguns instantes. Aguarde e tente novamente.')
    }
    if (unavailable.some(result => result.status === 'rejected' && (providerStatus(result.reason) === 401 || providerStatus(result.reason) === 403))) {
      throw new ApiError(503, 'A chave Blockfrost configurada no servidor não autorizou a consulta à Preprod.')
    }
    if (unavailable.length) throw new ApiError(502, 'A consulta dos fundos na Cardano falhou. Tente novamente em instantes.')
    const outputs = fetched.flatMap(result => result.status === 'fulfilled' ? result.value : [])
    const owned = outputs.filter(item => {
      if ((!inputKeys.has(outputKey(item.input)) && !collateralKeys.has(outputKey(item.input))) || item.output.scriptRef) return false
      try { walletIdentity(item.output.address); return true }
      catch { return false }
    })
    const liveOutputs = new Map<string, UTxO[]>()
    const addresses = [...new Set(owned.map(item => item.output.address))]
    for (let index = 0; index < addresses.length; index += 5) {
      await Promise.all(addresses.slice(index, index + 5).map(readLiveOutputs))
    }
    async function readLiveOutputs(paymentAddress: string) {
      const cached = liveOutputs.get(paymentAddress)
      if (cached) return cached
      try {
        const items = await provider!.fetchAddressUTxOs(paymentAddress)
        liveOutputs.set(paymentAddress, items)
        return items
      } catch (error) {
        if (providerStatus(error) === 404) return []
        if (providerStatus(error) === 429) throw new ApiError(503, 'A Blockfrost limitou a consulta dos fundos disponíveis. Aguarde e tente novamente.')
        throw new ApiError(502, 'Não foi possível confirmar os fundos disponíveis na Cardano.')
      }
    }
    const liveKeys = new Set([...liveOutputs.values()].flat().map(item => outputKey(item.input)))
    const available = owned.filter(item => liveKeys.has(outputKey(item.input)))
    let utxos = available.filter(item => inputKeys.has(outputKey(item.input)))
    if (action.kind === 'open' && !utxos.length && owned.some(item => inputKeys.has(outputKey(item.input)))) {
      // The published reference can consume the input the extension still reports.
      utxos = (await readLiveOutputs(address)).filter(item => item.output.address === address
        && !item.output.scriptRef && !item.output.scriptHash && !sameRef(item.input, progress.reference!))
    }
    const collateral = available.find(item => collateralKeys.has(outputKey(item.input)))
    if (!utxos.length) {
      const matched = outputs.filter(item => inputKeys.has(outputKey(item.input))).length
      console.warn('Cofre: nenhum UTxO de taxa aproveitável', { campaignId: this.campaignId, supplied: refs.length,
        knownTransactions: fetched.length - missing, missingTransactions: missing, matchedOutputs: matched })
      if (!refs.length) throw new ApiError(409, 'A Lace não retornou fundos para pagar a taxa. Confirme a conta e a rede Preprod na extensão.')
      if (owned.some(item => inputKeys.has(outputKey(item.input)))) {
        throw new ApiError(409, 'A Lace mostrou fundos que já foram gastos ou ainda não apareceram como disponíveis na Cardano. Aguarde a carteira sincronizar e tente novamente.')
      }
      if (matched) throw new ApiError(409, 'A Lace retornou fundos em um endereço incompatível ou com script. Troque ou reconecte a carteira de pagamento.')
      if (missing) throw new ApiError(409, `A Lace enviou ${refs.length} fundo(s), mas suas transações não foram encontradas na Preprod. Verifique em Lace → Network se está em Preprod; depois desconecte e reconecte a carteira no Ajuri.`)
      throw new ApiError(409, 'A Lace enviou fundos que não estão disponíveis para esta transação. Atualize a carteira e tente novamente.')
    }
    let current: UTxO | undefined
    let reference: UTxO | undefined
    try {
      [current, reference] = await Promise.all([
        progress.current ? provider.fetchAddressUTxOs(this.script.address).then(items => items.find(item => sameRef(item.input, progress.current!))) : undefined,
        progress.reference && action.kind !== 'open' ? provider.fetchAddressUTxOs(progress.reference.address).then(items => items.find(item => sameRef(item.input, progress.reference!) && item.output.scriptHash === this.script.hash)) : undefined,
      ])
    } catch (error) {
      if (providerStatus(error) === 429) throw new ApiError(503, 'A Blockfrost limitou as consultas. Aguarde e tente novamente.')
      throw new ApiError(502, 'Não foi possível consultar o estado atual do cofre na Cardano.')
    }
    if (progress.current && !current) throw new ApiError(409, 'O estado do cofre mudou na Cardano. Atualize e tente novamente.')
    const oldDatum = progress.datum ?? initial
    let transition: ReturnType<typeof advanceExpenseVault> | null = null
    if (action.kind !== 'reference' && action.kind !== 'open') {
      try { transition = advanceExpenseVault(oldDatum, action as ExpenseAction, amount(current!)) }
      catch (error) { throw new ApiError(409, error instanceof Error ? error.message : 'Transição do cofre inválida') }
    }
    const nextDatum = action.kind === 'reference' ? undefined : action.kind === 'open' ? initial : transition!.next
    const expectedBalance = action.kind === 'open' ? STATE_FLOOR : transition?.nextBalance
    const now = Date.now()
    const expiresAt = action.kind === 'vote' && oldDatum.active ? Math.min(now + validity, oldDatum.active.deadline - 2000) : now + validity
    if (expiresAt <= now + 1000) throw new ApiError(409, 'O prazo para votar terminou')
    if (this.drafts.size >= 32) throw new ApiError(429, 'Há muitas operações em revisão')
    let unsignedTx: string
    try {
      unsignedTx = await buildExpenseTx({ action, signer, address, utxos, collateral, network: this.chain.network,
        provider, script: this.script, expiresAt, datum: oldDatum, current, reference })
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (providerStatus(error) === 429) throw new ApiError(503, 'A Blockfrost limitou a montagem da transação. Aguarde e tente novamente.')
      const reason = error instanceof Error ? error.message : String(error)
      if (/collateral|garantia/i.test(reason)) throw new ApiError(409, 'A Lace precisa ter uma saída de garantia (collateral) disponível para esta operação.')
      if (/insufficient|not enough|saldo|minimum lovelace|minimum ada/i.test(reason)) {
        throw new ApiError(409, 'Saldo insuficiente para esta transação, a taxa e o mínimo exigido pela Cardano.')
      }
      throw new ApiError(409, 'Não foi possível montar a transação com os fundos atuais. Atualize a Lace e tente novamente.')
    }
    const builtTx = deserializeTx(unsignedTx)
    const referenceReserveLovelace = action.kind === 'reference'
      ? builtTx.body().outputs().values().find(output => Boolean(output.scriptRef()))?.amount().coin().toString()
      : undefined
    const draft: Draft = { id: crypto.randomUUID(), action, signer, txHash: resolveTxHash(unsignedTx), nextDatum,
      expectedBalance, payment: transition?.payment, stateRefund: transition?.stateRefund,
      recordId,
      unsignedTx, feeLovelace: builtTx.body().fee().toString(), referenceReserveLovelace, expiresAt }
    this.drafts.set(draft.id, draft)
    return { id: draft.id, action, unsignedTx, feeLovelace: draft.feeLovelace, referenceReserveLovelace, expiresAt }
  }

  async submit(body: Record<string, unknown>, signer: string) {
    if (this.busy) throw new ApiError(409, 'Já existe um envio em andamento')
    this.busy = true
    try {
      const provider = this.chain.provider
      if (!provider) throw new ApiError(503, 'A Cardano está indisponível')
      const progress = await this.sync()
      if (progress.pending && body.id === progress.pending.id && Date.now() < progress.pending.expiresAt) {
        if (progress.pending.signer !== signer) throw new ApiError(403, 'Entre com a carteira que preparou esta etapa')
        return await this.send(progress.pending)
      }
      const draft = typeof body.id === 'string' ? this.drafts.get(body.id) : undefined
      if (!draft || draft.expiresAt < Date.now() || progress.pending) throw new ApiError(409, 'Esta revisão perdeu a validade')
      if (draft.signer !== signer) throw new ApiError(403, 'Entre com a carteira que preparou esta etapa')
      if (typeof body.witnesses !== 'string' || body.witnesses.length > 40000 || !hex.test(body.witnesses)) throw new ApiError(400, 'Assinatura inválida')
      const signedTx = signedByWallet(draft.unsignedTx, body.witnesses, draft.txHash, draft.signer)
      const { unsignedTx: _, feeLovelace: __, ...intent } = draft
      const pending: Pending = { ...intent, signedTx }
      this.save({ ...progress, pending, notice: undefined })
      this.drafts.clear()
      return await this.send(pending)
    } finally {
      this.busy = false
    }
  }

  private async send(pending: Pending): Promise<Receipt> {
    try {
      const hash = await this.chain.provider!.submitTx(pending.signedTx)
      if (hash !== pending.txHash) throw new Error('Hash divergente')
    } catch (error) {
      const status = providerStatus(error)
      if (status && status >= 400 && status < 500 && status !== 429) {
        const reason = submissionRejection(error)
        const progress = this.progress()
        if (progress.pending?.id === pending.id) {
          delete progress.pending
          progress.notice = reason
          this.save(progress)
        }
        throw new ApiError(409, reason)
      }
      throw new ApiError(502, 'A rede ainda não confirmou o envio. Acompanhe antes de tentar outra operação.')
    }
    return { action: pending.action.kind, txHash: pending.txHash }
  }
}
