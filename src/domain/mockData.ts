import type { Contribution, Proposal } from './models'

export const libraryCampaignGoal = 10_000
export const presentationMemberCount = 6
const presentationDonorNames = ['Beatriz Souza', 'Rafael Costa', 'Camila Alves', 'Pedro Rocha', 'Luana Martins', 'Bruno Ferreira']
export const presentationDonations: Contribution[] = [10, 15, 20, 25, 30, 50].map((amount, index) => ({
  id: index + 5, label: presentationDonorNames[index], amount, status: 'confirmed', date: '04 dez 2026',
}))

export const initialContributions: Contribution[] = [
  { id: 1, label: 'Pessoa apoiadora', amount: 850, status: 'confirmed', date: '18 out 2026' },
  { id: 2, label: 'Contribuição anônima', amount: 320, status: 'confirmed', date: '17 out 2026' },
  { id: 3, label: 'Pessoa apoiadora', amount: 500, status: 'pending', date: '16 out 2026' },
  { id: 4, label: 'Pessoa apoiadora', amount: 250, status: 'disputed', date: '15 out 2026' },
  ...presentationDonations,
]
export const proposals: Proposal[] = [
  { id: 1, title: 'Reformar a cozinha comunitária', description: 'Troca do fogão e reparo da pia para ampliar os almoços de sábado.', amount: 1800, votes: 2, total: presentationMemberCount, status: 'Aberta' },
  { id: 2, title: 'Oficina de fotografia para jovens', description: 'Compra de materiais e contratação de uma educadora local.', amount: 950, votes: 4, total: presentationMemberCount, status: 'Aprovada' },
]
