import { useEffect, useState, type MouseEventHandler } from 'react'
import { api } from '../backend/client'
import { campaignPage, type CreatedCampaign } from '../domain/campaigns'
import { exampleProjectPage, exampleProjects } from '../domain/exampleProjects'
import { money } from '../domain/finance'
import { Icon } from '../ui/Icon'
import { libraryCampaignGoal } from '../domain/mockData'
import { libraryPhoto } from './ProjectExample'

const slideDuration = 7000
const coverFallback = '/assets/3d/ajuri-doacao.png'
const exampleSlides = [
  { id: 'biblioteca', title: 'Biblioteca de bairro para todo mundo', place: 'Jardim Aurora', category: 'Educação',
    description: 'Uma sala de leitura aberta a crianças, jovens e adultos do bairro.', goal: libraryCampaignGoal,
    image: libraryPhoto.image, href: '/campanhas/biblioteca' },
  ...exampleProjects.map(project => ({ ...project, href: exampleProjectPage(project.id) })),
]

export function CampaignCarousel({ onOpen }: { onOpen: MouseEventHandler<HTMLAnchorElement> }) {
  const [campaigns, setCampaigns] = useState<CreatedCampaign[] | null>(null)
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hovered, setHovered] = useState(false)
  const [slideFocused, setSlideFocused] = useState(false)
  const slides = campaigns?.length
    ? campaigns.map(campaign => ({ ...campaign, href: campaignPage(campaign.id) }))
    : exampleSlides
  const count = campaigns === null ? 0 : slides.length
  const slide = count ? slides[index] : undefined

  useEffect(() => {
    let active = true
    void api<CreatedCampaign[]>('/campaigns')
      .then(items => { if (active) setCampaigns(items.filter(item => item.status === 'active')) })
      .catch(() => { if (active) setCampaigns([]) })
    return () => { active = false }
  }, [])

  const rotating = count > 1 && playing && !hovered && !slideFocused
  useEffect(() => {
    if (!rotating) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex(current => (current + 1) % count)
    }, slideDuration)
    return () => window.clearInterval(timer)
  }, [count, index, rotating])

  function changeSlide(direction: number) {
    setIndex(current => (current + direction + count) % count)
  }

  return <section className="aj-campaign-carousel" aria-labelledby="aj-carousel-title" aria-roledescription="carrossel">
    <header className="aj-carousel-heading">
      <h2 id="aj-carousel-title">{campaigns?.length ? 'Campanhas abertas' : 'Campanhas em destaque'}</h2>
      {count > 1 && <button type="button" className="aj-carousel-toggle" onClick={() => setPlaying(value => !value)}
        aria-label={playing ? 'Pausar rotação automática' : 'Retomar rotação automática'}>
        {playing ? 'Pausar' : 'Retomar'}
      </button>}
    </header>
    {slide ? <>
      <div className="aj-carousel-stage" aria-live={rotating ? 'off' : 'polite'}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setHovered(true) }}
        onPointerLeave={() => setHovered(false)}>
        <article className="aj-carousel-slide" key={slide.id} aria-labelledby="aj-carousel-slide-title"
          onFocusCapture={() => setSlideFocused(true)}
          onBlurCapture={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setSlideFocused(false)
          }}>
          <div className={slide.image ? 'aj-carousel-cover' : 'aj-carousel-cover aj-carousel-cover-fallback'}>
            <img src={slide.image || coverFallback} alt="" width="960" height="540" />
          </div>
          <div className="aj-carousel-copy">
            <p className="aj-carousel-place">{slide.place} · {slide.category}</p>
            <h3 id="aj-carousel-slide-title">{slide.title}</h3>
            <p className="aj-carousel-description">{slide.description}</p>
            <p className="aj-carousel-goal">Meta <strong>{money(slide.goal)}</strong></p>
            <a href={slide.href} onClick={onOpen}>Ver campanha <Icon name="arrow" /></a>
          </div>
        </article>
      </div>
      {count > 1 && <div className="aj-carousel-controls">
        <span>{index + 1} de {count}</span>
        <div>
          <button type="button" onClick={() => changeSlide(-1)} aria-label="Campanha anterior"><Icon name="arrow" /></button>
          <button type="button" onClick={() => changeSlide(1)} aria-label="Próxima campanha"><Icon name="arrow" /></button>
        </div>
      </div>}
    </> : <div className="aj-carousel-loading" role="status">Carregando campanhas…</div>}
  </section>
}
