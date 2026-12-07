export const campaignCategories = ['Educação', 'Reconstrução', 'Água', 'Energia', 'Outros'] as const
export type CampaignCategory = typeof campaignCategories[number]
export const campaignPhotoLimit = 5 * 1024 * 1024
export type CreatedCampaign = {
  id: string
  title: string
  place: string
  category: CampaignCategory
  description: string
  goal: number
  status: 'draft' | 'active'
  vaultVersion: 1 | 2
  image?: string
}
export const campaignPage = (id: string) => `/campanhas/ver?id=${encodeURIComponent(id)}`
export const campaignSetupPage = (id: string) => `/campanhas/configurar?id=${encodeURIComponent(id)}`
export const campaignExpensePage = (id: string) => `${campaignSetupPage(id)}&publicar=despesa`
export const campaignReviewPage = (id: string) => `${campaignPage(id)}&aprovar=1`
