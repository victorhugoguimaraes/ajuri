import { useEffect, useMemo, useState } from 'react'
import { LibraryPhoto } from './ProjectExample'
import { api } from '../backend/client'
import { exampleProjectPage, exampleProjects } from '../domain/exampleProjects'
import { campaignCategories, campaignPage, type CampaignCategory, type CreatedCampaign } from '../domain/campaigns'

type Category = 'Todas' | CampaignCategory
type Campaign = { id: string; title: string; place: string; category: Exclude<Category, 'Todas'>; description: string; image: string; managed?: boolean; page?: string; examplePage?: string }
type Catalogue = { status: 'loading' } | { status: 'ready'; published: Campaign[] } | { status: 'error' }

const campaigns: Campaign[] = [
  { id: 'biblioteca', title: 'Biblioteca de bairro para todo mundo', place: 'Jardim Aurora', category: 'Educação', description: 'Conheça o plano do Coletivo Aurora para abrir uma sala de leitura no Jardim Aurora.', image: '', managed: true },
  ...exampleProjects.map(({ id, title, place, category, description, image }) => ({
    id, title, place, category, description, image, examplePage: exampleProjectPage(id),
  })),
]
const categories: Category[] = ['Todas', ...campaignCategories]
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

export function SearchView({ onOpenCampaign }: { onOpenCampaign: () => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<Category>('Todas')
  const [catalogue, setCatalogue] = useState<Catalogue>({ status: 'loading' })
  useEffect(() => {
    let mounted = true
    void api<CreatedCampaign[]>('/campaigns').then(items => {
      if (mounted) setCatalogue({ status: 'ready', published: items.map(campaign => ({ ...campaign, image: campaign.image ?? '', page: campaignPage(campaign.id) })) })
    }).catch(() => {
      if (mounted) setCatalogue({ status: 'error' })
    })
    return () => { mounted = false }
  }, [])
  const results = useMemo(() => {
    const available = catalogue.status === 'ready' ? [...catalogue.published, ...campaigns] : campaigns
    const term = normalize(query.trim())
    return available.filter(campaign => {
      if (category !== 'Todas' && campaign.category !== category) return false
      if (!term) return true
      return normalize(`${campaign.title} ${campaign.place} ${campaign.category} ${campaign.description}`).includes(term)
    })
  }, [catalogue, query, category])
  const publishedCount = results.filter(campaign => campaign.page).length

  return <div className="page workspace-page search-page resource-catalog">
    <header className="catalogue-heading catalogue-intro">
      <div><h1>Explorar campanhas</h1>
      <p>Encontre uma campanha pelo nome, pelo tema ou pelo lugar.</p></div>
      <a className="button primary" href="/campanhas/criar">Criar campanha</a>
    </header>
    <div className="search-controls"><label className="search-field"><span>Buscar campanhas</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, tema ou lugar" /></label><div className="search-categories" role="group" aria-label="Filtrar por tema">{categories.map((item) => <button key={item} type="button" className={category === item ? 'selected' : ''} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}</div></div>
    <p className="search-count" role="status">
      {catalogue.status === 'loading' && 'Carregando campanhas da comunidade…'}
      {catalogue.status === 'ready' && <>{publishedCount} {publishedCount === 1 ? 'campanha publicada' : 'campanhas publicadas'}{category !== 'Todas' && ` em ${category}`}</>}
    </p>
    {catalogue.status === 'error' && <p role="alert">A busca está incompleta porque as campanhas da comunidade não carregaram. Atualize a página para tentar de novo.</p>}
    {catalogue.status === 'ready' && results.length === 0 && <div className="search-empty"><h2>Nenhuma campanha encontrada</h2><p>Tente buscar outro nome ou limpe os filtros.</p><button onClick={() => { setQuery(''); setCategory('Todas') }}>Limpar busca</button></div>}
    {results.length > 0 && <div className="search-results">{results.map((campaign) => <article className="search-result" key={campaign.id}>
      <div className={campaign.image ? 'search-result-image' : 'search-result-image library-image'}>{campaign.managed ? <LibraryPhoto /> : campaign.image ? <img src={campaign.image} alt="" loading="lazy" /> : <div className="library-cover"><span>{campaign.managed ? "Coletivo Aurora" : campaign.place}</span><strong>{campaign.managed ? <>Mais livros.<br />Mais encontros.</> : campaign.title}</strong><span>{campaign.managed ? "Uma biblioteca para o bairro" : "Campanha da comunidade"}</span></div>}</div>
      <div className="search-result-content">
        <span className="search-result-meta">Campanha da comunidade</span>
        <h2>{campaign.title}</h2><p>{campaign.description}</p>
        <div className="search-result-foot"><span>{campaign.place}, {campaign.category}</span>
          {campaign.page ? <a href={campaign.page}>Ver campanha <span aria-hidden="true">↗</span></a> : campaign.managed ? <button type="button" onClick={onOpenCampaign}>Ver campanha <span aria-hidden="true">↗</span></button> : <a href={campaign.examplePage}>Ver campanha <span aria-hidden="true">↗</span></a>}
        </div>
      </div>
    </article>)}</div>}
  </div>
}
