import { checkSignature, resolveTxHash, type UTxO } from '@meshsdk/core'
import {
  Address, CredentialType, EnterpriseAddress, NetworkId, HexBlob, Ed25519PublicKey, Ed25519Signature,
  addVKeyWitnessSetToTransaction, deserializeTx, deserializeTxUnspentOutput, fromTxUnspentOutput,
} from '@meshsdk/core-cst'
import { ApiError } from './store'

type OutRef = UTxO['input']
const hex = /^(?:[0-9a-f]{2})+$/i

export function outputKey(ref: OutRef) {
  return ref.txHash + '#' + ref.outputIndex
}

export function paymentAddress(value: string) {
  let address: Address
  try {
    address = hex.test(value)
      ? Address.fromBytes(HexBlob(value))
      : Address.fromBech32(value)
  } catch {
    throw new ApiError(400, 'A carteira enviou um endereço inválido')
  }
  if (address.getNetworkId() !== NetworkId.Testnet) {
    throw new ApiError(400, 'Selecione a rede Cardano indicada no Ajuri')
  }
  const canonical = address.toBech32()
  const credential = address.getProps().paymentPart
  if (!canonical.startsWith('addr_test1') || credential?.type !== CredentialType.KeyHash) {
    throw new ApiError(400, 'Use um endereço de pagamento da sua carteira')
  }
  return { address: canonical, credential }
}

export async function verifyPaymentSignature(message: string, address: string, value: unknown) {
  if (!value || typeof value !== 'object' || !('key' in value) || !('signature' in value)) return false
  const { key, signature } = value
  if (typeof key !== 'string' || typeof signature !== 'string') return false
  try {
    const { credential } = paymentAddress(address)
    // Mesh also accepts the staking key for base addresses. Publishing requires the payment key.
    const paymentOnly = EnterpriseAddress.fromCredentials(NetworkId.Testnet, credential).toAddress().toBech32()
    return await checkSignature(message, { key, signature }, paymentOnly)
  } catch {
    return false
  }
}

export function readOutputRefs(value: unknown, maxItems = 60): OutRef[] {
  if (!Array.isArray(value) || value.length > maxItems || value.some(item => typeof item !== 'string' || !hex.test(item))) {
    throw new ApiError(400, 'A carteira enviou uma lista inválida de fundos.')
  }
  try {
    return value.map(cbor => fromTxUnspentOutput(deserializeTxUnspentOutput(cbor)).input)
  } catch {
    throw new ApiError(400, 'A carteira enviou um saldo que o Ajuri não conseguiu ler.')
  }
}

function hasValidWitness(signedTx: string, hash: string, requiredSigner?: string) {
  return deserializeTx(signedTx).witnessSet().vkeys()?.values().some(witness => {
    const key = Ed25519PublicKey.fromHex(witness.vkey())
    return (!requiredSigner || key.hash().hex() === requiredSigner) && key.verify(Ed25519Signature.fromHex(witness.signature()), HexBlob(hash))
  })
}

export function signedByWallet(unsignedTx: string, witnesses: string, hash: string, requiredSigner?: string) {
  try {
    const signedTx = addVKeyWitnessSetToTransaction(unsignedTx, witnesses)
    if (resolveTxHash(signedTx) === hash && hasValidWitness(signedTx, hash, requiredSigner)) return signedTx
  } catch {
    // Invalid CBOR and invalid signatures both require a fresh signature from the wallet.
  }
  throw new ApiError(400, 'A assinatura não corresponde à carteira ou à transação em revisão.')
}
