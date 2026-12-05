import { MeshTxBuilder, applyParamsToScript, mConStr0, mConStr1, mConStr2, mConStr3, resolvePlutusScriptAddress, resolvePlutusScriptHash, resolveSlotNo, type BlockfrostProvider, type UTxO } from '@meshsdk/core'
import { EnterpriseAddress, CredentialType, Hash28ByteBase16, NetworkId } from '@meshsdk/core-cst'
import blueprint from '../contracts/plutus.json'
import { vaultAmount, type VaultAction } from '../src/domain/vault'
import type { TestNetwork } from '../src/domain/api'
import { ApiError } from './store'

const ada = [{ unit: 'lovelace', quantity: String(vaultAmount * 1_000_000) }]
export type VaultDatum = { supporter: string; refundAfter: number; stage: 0 | 1 | 2 }
export type VaultScript = ReturnType<typeof vaultScript>

export function paymentDestination(key: string) {
  return EnterpriseAddress.fromCredentials(NetworkId.Testnet, {
    hash: Hash28ByteBase16(key), type: CredentialType.KeyHash,
  }).toAddress().toBech32()
}

export function vaultScript(organizer: string, community: string, campaignId?: string) {
  const title = campaignId ? 'vault.campaign_milestone.spend' : 'vault.milestone.spend'
  const validator = blueprint.validators.find(entry => entry.title === title)
  if (!validator) throw new Error('Contrato do cofre ausente. Execute aiken build em contracts.')
  const parameters = campaignId ? [campaignId.replaceAll('-', ''), organizer, community] : [organizer, community]
  const code = applyParamsToScript(validator.compiledCode, parameters, 'Mesh')
  const address = resolvePlutusScriptAddress({ code, version: 'V3' }, 0)
  return { code, address, hash: resolvePlutusScriptHash(address), destination: paymentDestination(organizer) }
}

export function vaultDatum(datum: VaultDatum) {
  return mConStr0([datum.supporter, datum.refundAfter, [mConStr0([]), mConStr1([]), mConStr2([])][datum.stage]])
}

const redeemer = { organizer: mConStr0([]), community: mConStr1([]), release: mConStr2([]), refund: mConStr3([]) }

export async function buildVaultTx(input: {
  action: VaultAction; signer: string; address: string; utxos: UTxO[]; collateral?: UTxO
  network: TestNetwork; provider: BlockfrostProvider; script: VaultScript; expiresAt: number
  datum?: VaultDatum; current?: UTxO; reference?: UTxO
}) {
  const { action, signer, address, utxos, collateral, network, provider, script, expiresAt, datum, current, reference } = input
  const builder = new MeshTxBuilder({ fetcher: provider, evaluator: provider })
  builder.protocolParams(await provider.fetchProtocolParameters()).setNetwork(network)
  builder.requiredSignerHash(signer).invalidHereafter(Number(resolveSlotNo(network, expiresAt))).changeAddress(address)

  const spendable = collateral
    ? utxos.filter(item => item.input.txHash !== collateral.input.txHash || item.input.outputIndex !== collateral.input.outputIndex)
    : utxos
  if (action === 'reference') {
    builder.txOut(address, [{ unit: 'lovelace', quantity: '1000000' }]).txOutReferenceScript(script.code, 'V3')
  } else if (action === 'fund') {
    builder.txOut(script.address, ada).txOutInlineDatumValue(vaultDatum(datum!))
  } else {
    if (!current || !datum) throw new ApiError(409, 'Atualize o cofre antes de continuar.')
    if (!collateral) throw new ApiError(400, 'Reserve garantia (collateral) na extensão da carteira para assinar esta etapa.')
    builder.spendingPlutusScriptV3()
      .txIn(current.input.txHash, current.input.outputIndex, current.output.amount, current.output.address)
      .txInInlineDatumPresent()
      .txInRedeemerValue(redeemer[action])
    if (reference?.output.scriptRef) {
      builder.spendingTxInReference(reference.input.txHash, reference.input.outputIndex, String(reference.output.scriptRef.length / 2), script.hash)
    } else {
      builder.txInScript(script.code)
    }
    builder.txInCollateral(collateral.input.txHash, collateral.input.outputIndex, collateral.output.amount, collateral.output.address)
    if (action === 'organizer' || action === 'community') {
      builder.txOut(script.address, ada).txOutInlineDatumValue(vaultDatum(datum))
    } else {
      const recipient = action === 'release' ? script.destination : paymentDestination(datum.supporter)
      if (action === 'refund') builder.invalidBefore(Number(resolveSlotNo(network, datum.refundAfter)) + 2)
      builder.txOut(recipient, ada)
    }
  }
  if (!spendable.length) throw new ApiError(400, 'Sua carteira precisa de tADA livre para a operação e a taxa.')
  return builder.selectUtxosFrom(spendable).complete()
}
