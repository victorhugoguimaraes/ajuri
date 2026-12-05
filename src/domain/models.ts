export type ProfilePage = 'profile' | 'settings' | 'profile-wallet' | 'my-campaigns'
export type View = 'landing' | 'campaign-public' | 'overview' | 'search' | 'campaign' | 'governance' | 'finance' | 'publications' | 'login' | 'create-campaign' | 'created-campaign' | 'campaign-setup' | ProfilePage
type ContributionStatus = 'confirmed' | 'pending' | 'disputed'
export type Contribution = { id: number; label: string; amount: number; status: ContributionStatus; date: string }
export type Proposal = { id: number; title: string; description: string; amount: number; votes: number; total: number; status: 'Aberta' | 'Aprovada' | 'Encerrada' }
export type CampaignLedger = { contributions: Contribution[]; expenses: number; goal: number }
