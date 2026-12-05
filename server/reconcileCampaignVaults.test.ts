import { expect, test } from 'bun:test'
import { reconcileCampaignVaultsOnce } from './reconcileCampaignVaults'

type Options = Parameters<typeof reconcileCampaignVaultsOnce>[0]
type LogEntry = Parameters<NonNullable<Options['log']>>[0]
const settings = { owner: 1, status: 'draft', organizer: 'endereço-organizador', community: 'endereço-comunidade', network: 'preview', version: 1 } as const
const providerFailure = new Error('chave-teste cookie-teste endereço-teste corpo-assinado-teste\nmensagem-do-provedor')
const emptyStore = {
  pendingCampaignActivations: () => [],
  pendingCampaignReleases: () => [],
  campaignVaultSettings: () => settings,
}

test('isola a falha de um cofre e processa sua pendência na próxima passagem', async () => {
  const logs: LogEntry[] = []
  const pending = new Set(['primeira', 'segunda'])
  const lookups: string[] = []
  let failFirst = true
  let time = 0
  const options: Options = {
    store: {
      ...emptyStore,
      pendingCampaignActivations: network => {
        expect(network).toBe('preview')
        return [...pending].map(id => ({ id }))
      },
    },
    chain: { network: 'preview', provider: {} },
    getCampaignVault: id => ({ status: async () => {
      lookups.push(id)
      if (id === 'primeira' && failFirst) throw providerFailure
      pending.delete(id)
      return { pending: null }
    } }),
    log: entry => logs.push(entry),
    now: () => (time += 3),
  }

  const partial = await reconcileCampaignVaultsOnce(options)
  expect(pending).toEqual(new Set(['primeira']))
  expect(lookups).toEqual(['primeira', 'segunda'])
  expect(partial).toEqual({
    event: 'vault_reconciliation_pass', outcome: 'partial_failure', durationMs: 3,
    pendingCount: 2, checkedCount: 1, clearedCount: 1, failureCount: 1,
  })
  expect(logs).toEqual([
    { event: 'vault_reconciliation_failure', target: 'campaign_activation', code: 'VAULT_STATUS_FAILED' },
    partial,
  ])

  failFirst = false
  const recovered = await reconcileCampaignVaultsOnce(options)
  expect(pending.size).toBe(0)
  expect(lookups).toEqual(['primeira', 'segunda', 'primeira'])
  expect(recovered).toMatchObject({ outcome: 'success', pendingCount: 1, checkedCount: 1, clearedCount: 1, failureCount: 0 })
  expect(logs.at(-1)).toEqual(recovered)
})

test('registra falha geral de seleção e da biblioteca com códigos controlados', async () => {
  const logs: LogEntry[] = []
  const result = await reconcileCampaignVaultsOnce({
    store: {
      ...emptyStore,
      pendingCampaignActivations: () => { throw providerFailure },
      pendingCampaignReleases: () => [{ id: 'campanha' }],
      campaignVaultSettings: () => null,
    },
    chain: { network: 'preview', provider: {} },
    vault: {
      hasPendingRelease: () => { throw providerFailure },
      status: async () => { throw new Error('Cofre não deveria ser consultado') },
    },
    getCampaignVault: () => { throw new Error('Cofre sem configuração') },
    log: entry => logs.push(entry),
    now: () => 0,
  })
  expect(result).toEqual({
    event: 'vault_reconciliation_pass', outcome: 'failure', durationMs: 0,
    pendingCount: 1, checkedCount: 0, clearedCount: 0, failureCount: 3,
  })
  expect(logs).toEqual([
    { event: 'vault_reconciliation_failure', target: 'library_release', code: 'PENDING_CHECK_FAILED' },
    { event: 'vault_reconciliation_failure', target: 'campaign_activation', code: 'PENDING_LIST_FAILED' },
    { event: 'vault_reconciliation_failure', target: 'campaign_release', code: 'SETTINGS_MISSING' },
    result,
  ])
})

test('consulta a biblioteca e segue para campanhas mesmo com falha do logger e de leitura de configuração', async () => {
  const result = await reconcileCampaignVaultsOnce({
    store: {
      ...emptyStore,
      pendingCampaignReleases: () => [{ id: 'inacessível' }, { id: 'disponível' }],
      campaignVaultSettings: id => {
        if (id === 'inacessível') throw providerFailure
        return settings
      },
    },
    chain: { network: 'preview', provider: {} },
    vault: { hasPendingRelease: () => true, status: async () => { throw providerFailure } },
    getCampaignVault: () => ({ status: async () => ({ pending: { id: 'pendente', demo: false, action: 'release', txHash: 'hash-teste' } }) }),
    log: () => { throw new Error('Logger indisponível') },
  })
  expect(result).toMatchObject({ outcome: 'partial_failure', pendingCount: 3, checkedCount: 1, clearedCount: 0, failureCount: 2 })
})

test.each([[null, 'skipped'], [{}, 'idle']])('devolve %j como %s sem emitir log vazio', async (provider, outcome) => {
  const logs: LogEntry[] = []
  let lists = 0
  const result = await reconcileCampaignVaultsOnce({
    store: { ...emptyStore, pendingCampaignActivations: () => { lists++; return [] } },
    chain: { network: 'preview', provider },
    getCampaignVault: () => { throw new Error('Sem cofre pendente') },
    log: entry => logs.push(entry),
  })
  expect(result).toMatchObject({ outcome, pendingCount: 0, checkedCount: 0, clearedCount: 0, failureCount: 0 })
  expect(lists).toBe(provider ? 1 : 0)
  expect(logs).toEqual([])
})
