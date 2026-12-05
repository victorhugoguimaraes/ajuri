import type { Contribution, Proposal } from './models'
export type TestNetwork = 'preview' | 'preprod'
export const networkName = (network: TestNetwork) => network === 'preprod' ? 'Preprod' : 'Preview'
export const explorerTx = (network: TestNetwork, hash: string) => `https://${network}.cardanoscan.io/transaction/${hash}`

type Expense = { id: number; description: string; amount: number; date: string }
export type AuditEvent = { sequence: number; kind: string; payload: string; recordHash: string; previousHash: string; eventHash: string; createdAt: string; txHash: string | null }
export type ScriptReference = { txHash: string; outputIndex: number; address: string }
export type ChainJob = { kind: 'event' | 'reference'; id: string; sequence: number; status: 'prepared' | 'submitted' | 'confirmed' | 'expired' | 'failed'; txHash: string; unsignedTx?: string; feeLovelace?: string; expiresAt: number; eventHash: string }
export type Account = { username: string; name: string; canManage: boolean; nickname?: string; avatar?: string }
export type AppSnapshot = { campaign: { id: string; title: string; goal: number }; contributions: Contribution[]; proposals: Proposal[]; expenses: Expense[]; events: AuditEvent[]; votes: number[]; account: Account | null; session: { authenticated: boolean; walletAddress: string | null; signingMode: 'local'|'extension'|null; localWalletAvailable:boolean }; blockchain: { network: TestNetwork; configured: boolean; owner: string | null; scriptAddress: string; reference: ScriptReference | null; job: ChainJob | null } }
