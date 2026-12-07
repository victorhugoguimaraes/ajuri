import { expect, test } from 'bun:test'
import { badgeNotifications, badgeWalletOwner, linkBadgeWallet, updateAchievements } from './achievements'
import { Store } from './store'

test('reconhece três campanhas distintas e fecha o Top 3 por carteira e mês', () => {
  const store = new Store(':memory:')
  try {
    const network = 'preprod'
    linkBadgeWallet(store, network, 'ana', 'carteira-ana')
    linkBadgeWallet(store, network, 'outra-conta', 'carteira-ana')
    expect(badgeWalletOwner(store, network, 'carteira-ana')).toBe('ana')

    let reference = 0
    function supports(signer: string, total: number, day: string, targetNetwork = network) {
      for (let i = 0; i < total; i++) {
        store.db.run('INSERT INTO donor_badges(campaign,network,title,supporter,released_at) VALUES(?,?,?,?,?)',
          [`campanha-${++reference}`, targetNetwork, 'Mutirão', signer, `${day}T12:00:00.000Z`])
      }
    }
    supports('carteira-ana', 2, '2026-11-10')
    supports('carteira-ana', 1, '2026-11-08', 'preview')
    updateAchievements(store, network, 'ana', '2026-11-20T00:00:00.000Z')
    expect(badgeNotifications(store, network, 'ana').items.map(item => item.kind)).toEqual(['support', 'support'])

    supports('carteira-ana', 1, '2026-11-12')
    supports('carteira-lider', 4, '2026-11-09')
    supports('carteira-terceira', 3, '2026-11-20')
    supports('carteira-quarta', 1, '2026-11-09')
    linkBadgeWallet(store, network, 'quarta', 'carteira-quarta')
    updateAchievements(store, network, 'ana', '2026-11-25T00:00:00.000Z')
    expect(badgeNotifications(store, network, 'ana').items.filter(item => item.kind === 'top_three')).toHaveLength(0)
    updateAchievements(store, network, 'ana', '2026-12-01T00:00:00.000Z')
    updateAchievements(store, network, 'ana', '2026-12-01T00:00:01.000Z')
    updateAchievements(store, network, 'quarta', '2026-12-01T00:00:00.000Z')

    const items = badgeNotifications(store, network, 'ana').items
    expect(items.filter(item => item.kind === 'three_campaigns')).toHaveLength(1)
    expect(items.filter(item => item.kind === 'top_three')).toMatchObject([{ rank: 2, title: 'Top 3 doações · 11/2026' }])
    expect(badgeNotifications(store, network, 'quarta').items.every(item => item.kind === 'support')).toBe(true)
  } finally { store.db.close() }
})
