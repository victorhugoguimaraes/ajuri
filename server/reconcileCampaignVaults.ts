import type { VaultStatus } from '../src/domain/vault'
import type { Blockchain } from './blockchain'
import type { Store } from './store'
import type { CampaignVault } from './vault'

type Settings = NonNullable<ReturnType<Store['campaignVaultSettings']>>
type Vault = { status: () => Promise<Pick<VaultStatus, 'pending'>> }
type Target = 'library_release' | 'campaign_activation' | 'campaign_release'
type Failure = {
  event: 'vault_reconciliation_failure'
  target: Target
  code: 'PENDING_CHECK_FAILED' | 'PENDING_LIST_FAILED' | 'SETTINGS_LOOKUP_FAILED' | 'SETTINGS_MISSING' | 'VAULT_STATUS_FAILED'
}
type Summary = {
  event: 'vault_reconciliation_pass'
  outcome: 'skipped' | 'idle' | 'success' | 'partial_failure' | 'failure'
  durationMs: number
  pendingCount: number
  checkedCount: number
  clearedCount: number
  failureCount: number
}
type LogEntry = Failure | Summary

type Options = {
  store: Pick<Store, 'pendingCampaignActivations' | 'pendingCampaignReleases' | 'campaignVaultSettings'>
  chain: Pick<Blockchain, 'network'> & { provider: unknown }
  vault?: Vault & Pick<CampaignVault, 'hasPendingRelease'>
  getCampaignVault: (id: string, settings: Settings) => Vault
  log?: (entry: LogEntry) => void
  now?: () => number
}

function logEntry(entry: LogEntry) {
  const line = JSON.stringify(entry)
  if (entry.event === 'vault_reconciliation_failure' || entry.failureCount > 0) console.warn(line)
  else console.info(line)
}

export async function reconcileCampaignVaultsOnce({
  store, chain, vault, getCampaignVault, log = logEntry, now = () => performance.now(),
}: Options): Promise<Summary> {
  const started = now()
  let pendingCount = 0
  let checkedCount = 0
  let clearedCount = 0
  let failureCount = 0

  function emit(entry: LogEntry) {
    try { log(entry) } catch { /* A sink failure must not interrupt reconciliation. */ }
  }

  function fail(target: Target, code: Failure['code']) {
    failureCount++
    emit({ event: 'vault_reconciliation_failure', target, code })
  }

  async function checkVault(target: Target, getVault: () => Vault) {
    try {
      const status = await getVault().status()
      checkedCount++
      if (status.pending === null) clearedCount++
    } catch {
      fail(target, 'VAULT_STATUS_FAILED')
    }
  }

  async function checkCampaigns(target: Target, list: (network: string) => { id: string }[]) {
    let campaigns
    try {
      campaigns = list(chain.network)
    } catch {
      fail(target, 'PENDING_LIST_FAILED')
      return
    }
    pendingCount += campaigns.length
    for (const { id } of campaigns) {
      let settings
      try {
        settings = store.campaignVaultSettings(id)
      } catch {
        fail(target, 'SETTINGS_LOOKUP_FAILED')
        continue
      }
      if (!settings) {
        fail(target, 'SETTINGS_MISSING')
        continue
      }
      await checkVault(target, () => getCampaignVault(id, settings))
    }
  }

  if (chain.provider) {
    if (vault) {
      let pendingRelease = false
      try {
        pendingRelease = vault.hasPendingRelease()
      } catch {
        fail('library_release', 'PENDING_CHECK_FAILED')
      }
      if (pendingRelease) {
        pendingCount++
        await checkVault('library_release', () => vault)
      }
    }
    await checkCampaigns('campaign_activation', network => store.pendingCampaignActivations(network))
    await checkCampaigns('campaign_release', network => store.pendingCampaignReleases(network))
  }

  let outcome: Summary['outcome'] = chain.provider ? 'idle' : 'skipped'
  if (failureCount) outcome = checkedCount ? 'partial_failure' : 'failure'
  else if (pendingCount) outcome = 'success'
  const summary: Summary = {
    event: 'vault_reconciliation_pass', outcome, durationMs: Math.round(now() - started),
    pendingCount, checkedCount, clearedCount, failureCount,
  }
  if (outcome !== 'idle' && outcome !== 'skipped') emit(summary)
  return summary
}
