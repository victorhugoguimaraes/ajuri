export const badgeKinds = {
  support: {
    name: 'Apoio que chegou',
    description: 'Teve um apoio liberado para a campanha na Cardano.',
    color: '#f7bd65',
    emblem: '<path fill="#843b19" d="M32 44 17 30c-10-10 5-20 15-9 10-11 25-1 15 9Z"/>',
  },
  three_campaigns: {
    name: 'Rede de apoios',
    description: 'Teve apoios liberados em três campanhas diferentes.',
    color: '#afd0b4',
    emblem: '<path fill="none" stroke="#245040" stroke-width="3" d="m20 41 12-19 12 19Z"/><g fill="#245040"><circle cx="20" cy="41" r="6"/><circle cx="32" cy="22" r="6"/><circle cx="44" cy="41" r="6"/></g>',
  },
  first_comment: {
    name: 'Puxou conversa',
    description: 'Publicou seu primeiro comentário numa campanha.',
    color: '#c3d2ef',
    emblem: '<path fill="#2d456c" d="M14 18h36v23H29l-9 7v-7h-6Z"/><path stroke="#fff" stroke-width="2" d="M21 26h22m-22 7h15"/>',
  },
  top_three: {
    name: 'Top 3 doações',
    description: 'Ficou entre as três carteiras com mais apoio liberado no mês.',
    color: '#e9c3b5',
    emblem: '<path fill="#853d39" d="M13 35h12v12H13zm13-13h12v25H26zm13 8h12v17H39z"/><path stroke="#853d39" fill="none" d="m32 10 1.5 4.5H38l-3.6 2.7 1.4 4.3L32 19l-3.8 2.5 1.4-4.3-3.6-2.7h4.5Z"/>',
  },
} as const

export type BadgeKind = keyof typeof badgeKinds
export type Badge = {
  campaign: string
  kind: BadgeKind
  title: string
  rank: number | null
  unit: string | null
  txHash: string | null
  confirmed: boolean
}
export type BadgeResponse = { canIssue: boolean; walletConnected: boolean; badges: Badge[] }
type BadgeNotification = { id: string; kind: BadgeKind; title: string; rank: number | null; seen: boolean }
export type BadgeNotifications = { unread: number; items: BadgeNotification[] }

export function badgeArtwork(kind: BadgeKind) {
  const { color, emblem } = badgeKinds[kind]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${color}" d="M32 1 58 16v32L32 63 6 48V16Z"/><path fill="none" stroke="#101010" stroke-opacity=".25" d="m32 6 22 12v28L32 58 10 46V18Z"/>${emblem}</svg>`
}
