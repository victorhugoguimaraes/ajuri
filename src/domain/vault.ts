import type { TestNetwork } from './api'

export const vaultActions = ['reference', 'fund', 'organizer', 'community', 'release', 'refund'] as const
export type VaultAction = typeof vaultActions[number]
export type VaultArea = 'support' | 'management' | 'review'
export const isSupportAction = (action: unknown) => action === 'fund' || action === 'refund'
export const vaultAmount = 10
export type VaultReceipt = { action: VaultAction; txHash: string }
export type VaultStatus = {
  network: TestNetwork
  available: boolean
  demoAvailable?: boolean
  walletAddress?: string | null
  address: string | null
  destination: string | null
  receipts: VaultReceipt[]
  pending: (VaultReceipt & { id: string; demo: boolean }) | null
  notice?: string
  balance: number | null
  refundAfter: number | null
  next: VaultAction | null
}
export type VaultDraft = {
  id: string
  action: VaultAction
  unsignedTx: string
  feeLovelace: string
  expiresAt: number
}
