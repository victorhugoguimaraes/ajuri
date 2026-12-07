import {
  type UTxO,
  BlockfrostProvider,
  MeshTxBuilder,
  applyParamsToScript,
  deserializeAddress,
  mConStr0,
  resolvePlutusScriptAddress,
  resolvePlutusScriptHash,
  stringToHex,
  resolveSlotNo,
} from '@meshsdk/core'
import blueprint from '../../contracts/plutus.json'
import type { CardanoNetwork } from './config'

export type CampaignAnchor = {
  ownerKeyHash: string
  campaignId: string
  sequence: bigint
  lastEventHash: string
}

export type PublicAuditEvent = {
  campaignId: string
  sequence: number
  kind: 'campaign-created' | 'contribution-recorded' | 'contribution-confirmed' | 'contribution-disputed' | 'proposal-created' | 'vote-cast' | 'proposal-result' | 'expense-published'
  recordHash: string
}

export interface AnchorWallet {
  getChangeAddressBech32(): Promise<string>
  getUtxosMesh(): Promise<UTxO[]>
  getCollateralMesh(): Promise<UTxO[]>
  getNetworkId(): Promise<number>
}

type AnchorProvider = BlockfrostProvider

const hashPattern = /^[0-9a-f]{64}$/
const validator = blueprint.validators.find((entry) => entry.title === 'ajuri.campaign_registry.spend')
if (!validator) throw new Error('Validator campaign_registry ausente do blueprint Aiken')
const scriptCbor = applyParamsToScript(validator.compiledCode, [])
export const anchorScriptHash = resolvePlutusScriptHash(anchorAddress('preview'))

export function isAnchorReference(utxo: UTxO) {
  return Boolean(utxo.output.scriptRef && utxo.output.scriptHash === anchorScriptHash)
}

export async function buildPublishReference(wallet: AnchorWallet, provider: AnchorProvider, network: CardanoNetwork, expiresAt: number) {
  await ensureWalletNetwork(wallet, network)
  const address = await wallet.getChangeAddressBech32()
  const tx = new MeshTxBuilder({ fetcher: provider })
  tx.protocolParams(await provider.fetchProtocolParameters()).setNetwork(network)
  return tx.txOut(address, [{ unit: 'lovelace', quantity: '1000000' }])
    .txOutReferenceScript(scriptCbor, 'V3')
    .invalidHereafter(Number(resolveSlotNo(network, expiresAt)))
    .changeAddress(address)
    .selectUtxosFrom(await wallet.getUtxosMesh())
    .complete()
}

export function anchorAddress(network: CardanoNetwork) {
  return resolvePlutusScriptAddress({ code: scriptCbor, version: 'V3' }, network === 'mainnet' ? 1 : 0)
}

export async function hashPublicEvent(event: PublicAuditEvent): Promise<string> {
  if (!hashPattern.test(event.recordHash)) throw new Error('recordHash deve ser um SHA-256 hexadecimal')
  if (!event.campaignId || !Number.isSafeInteger(event.sequence) || event.sequence < 0) throw new Error('Evento público inválido')
  const payload = JSON.stringify(['ajuri:audit:v1', event.campaignId, event.sequence, event.kind, event.recordHash])
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('')
}

async function ensureWalletNetwork(wallet: AnchorWallet, network: CardanoNetwork) {
  const expected = network === 'mainnet' ? 1 : 0
  if (await wallet.getNetworkId() !== expected) throw new Error('A carteira está na rede Cardano incorreta')
}

function datum(anchor: CampaignAnchor) {
  if (!anchor.campaignId || !hashPattern.test(anchor.lastEventHash)) throw new Error('Estado da campanha inválido')
  return mConStr0([anchor.ownerKeyHash, stringToHex(anchor.campaignId), anchor.sequence, anchor.lastEventHash])
}

export async function buildCreateAnchor(wallet: AnchorWallet, provider: AnchorProvider, network: CardanoNetwork, campaignId: string, initialEventHash: string, expiresAt = Date.now() + 600000) {
  await ensureWalletNetwork(wallet, network)
  const address = await wallet.getChangeAddressBech32()
  const anchor: CampaignAnchor = {
    ownerKeyHash: deserializeAddress(address).pubKeyHash,
    campaignId,
    sequence: 0n,
    lastEventHash: initialEventHash,
  }
  if (!anchor.ownerKeyHash) throw new Error('A carteira precisa usar uma chave de pagamento')
  const tx = new MeshTxBuilder({ fetcher: provider })
  tx.protocolParams(await provider.fetchProtocolParameters()).setNetwork(network)
  const unsignedTx = await tx
    .txOut(anchorAddress(network), [{ unit: 'lovelace', quantity: '2000000' }])
    .txOutInlineDatumValue(datum(anchor))
    .txOut(address, [{ unit: 'lovelace', quantity: '5000000' }])
    .invalidHereafter(Number(resolveSlotNo(network, expiresAt)))
    .changeAddress(address)
    .selectUtxosFrom(await wallet.getUtxosMesh())
    .complete()
  return { unsignedTx, anchor }
}

export async function buildAppendAnchor(wallet: AnchorWallet, provider: AnchorProvider, network: CardanoNetwork, utxo: UTxO, current: CampaignAnchor, eventHash: string, referenceScript: UTxO, expiresAt = Date.now() + 600000) {
  if (!hashPattern.test(eventHash)) throw new Error('eventHash deve ser um SHA-256 hexadecimal')
  if (utxo.output.address !== anchorAddress(network)) throw new Error('UTxO não pertence ao validator Ajuri')
  await ensureWalletNetwork(wallet, network)
  const address = await wallet.getChangeAddressBech32()
  const ownerKeyHash = deserializeAddress(address).pubKeyHash
  if (ownerKeyHash !== current.ownerKeyHash) throw new Error('A carteira não é responsável pela campanha')
  const collateral = (await wallet.getCollateralMesh())[0]
  if (!collateral) throw new Error('A carteira precisa de collateral para usar o validator')
  if (!isAnchorReference(referenceScript)) throw new Error('O script de referência não corresponde ao validador Ajuri')
  const next: CampaignAnchor = { ...current, sequence: current.sequence + 1n, lastEventHash: eventHash }
  const tx = new MeshTxBuilder({ fetcher: provider, evaluator: provider })
  tx.protocolParams(await provider.fetchProtocolParameters()).setNetwork(network)
  const unsignedTx = await tx
    .spendingPlutusScriptV3()
    .txIn(utxo.input.txHash, utxo.input.outputIndex, utxo.output.amount, utxo.output.address)
    .txInInlineDatumPresent()
    .txInRedeemerValue(mConStr0([eventHash]))
    .spendingTxInReference(
      referenceScript.input.txHash,
      referenceScript.input.outputIndex,
      String(referenceScript.output.scriptRef!.length / 2),
      anchorScriptHash,
    )
    .txOut(anchorAddress(network), utxo.output.amount)
    .txOutInlineDatumValue(datum(next))
    .requiredSignerHash(ownerKeyHash)
    .txInCollateral(collateral.input.txHash, collateral.input.outputIndex, collateral.output.amount, collateral.output.address)
    .invalidHereafter(Number(resolveSlotNo(network, expiresAt)))
    .changeAddress(address)
    .selectUtxosFrom((await wallet.getUtxosMesh()).filter(item => item.input.txHash !== collateral.input.txHash || item.input.outputIndex !== collateral.input.outputIndex))
    .complete()
  return { unsignedTx, anchor: next }
}
