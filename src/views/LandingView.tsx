import type { MouseEventHandler, ReactNode } from 'react'
import { BrandMark, BrandSignature } from '../ui/BrandMark'
import { CampaignCarousel } from './CampaignCarousel'
import { exampleProjectPage, exampleProjects } from '../domain/exampleProjects'
import { Icon } from '../ui/Icon'
import { libraryPhoto } from './ProjectExample'

type LandingViewProps = { onExplore: MouseEventHandler<HTMLAnchorElement>; onCreate: MouseEventHandler<HTMLAnchorElement>; onOpenCampaign: MouseEventHandler<HTMLAnchorElement>; accountAccess: ReactNode }

export function LandingView({ onExplore, onCreate, onOpenCampaign, accountAccess }: LandingViewProps) {
  return <div className="aj-page">
    <a className="aj-skip" href="#conteudo">Pular para o conteúdo</a>
    <header className="aj-header">
      <a className="aj-logo" href="/" aria-label="Página inicial do Ajuri"><BrandSignature /></a>
      <nav aria-label="Menu principal">
        <a href="#sobre">O que é o Ajuri</a>
        <a href="#historia">Nossa história</a>
        <a href="#metodo">Como funciona</a>
        <a href="#registro">Transparência</a>
        <a href="#iniciativas">Projetos</a>
        <a href="/campanhas" onClick={onExplore}>Campanhas</a>
        <a href="/campanhas/criar" onClick={onCreate}>Criar campanha</a>
      </nav>
      <div className="landing-account">{accountAccess}</div>
    </header>
    <main id="conteudo" tabIndex={-1}>
      <section className="aj-hero" aria-labelledby="aj-title">
        <div className="aj-hero-copy">
          <h1 id="aj-title">Junte apoio para um projeto da sua comunidade.</h1>
          <p>No Ajuri, você cria uma campanha, apresenta o que precisa e acompanha os apoios. Quem contribui pode ver as contas e as aprovações para usar o dinheiro.</p>
          <div className="aj-hero-actions"><a className="aj-primary" href="/campanhas" onClick={onExplore}>Explorar campanhas</a><a href="/campanhas/criar" onClick={onCreate}>Criar campanha</a></div>
          <p className="aj-hero-test-note">As operações na Cardano usam tADA, sem valor monetário.</p>
        </div>
        <CampaignCarousel onOpen={onOpenCampaign} />
      </section>
      <section className="aj-vault-explainer" aria-labelledby="aj-vault-explainer-title">
        <div className="aj-vault-intro">
          <h2 id="aj-vault-explainer-title">Do seu apoio à realização do projeto.</h2>
          <p>O dinheiro fica no cofre da Cardano. Para sair, precisa da aprovação de quem organiza e de uma pessoa da comunidade.</p>
          <a href="/campanhas/biblioteca#cofre">Conhecer o cofre <Icon name="arrow" /></a>
        </div>
        <div className="aj-vault-journey">
          <ol aria-label="Como o apoio chega à campanha">
            <li>
              <span className="aj-journey-step" aria-hidden="true">1</span>
              <h3>Você apoia</h3>
              <p>Sua contribuição entra no cofre. Você pode conferir o depósito na Cardano.</p>
            </li>
            <li>
              <span className="aj-journey-step" aria-hidden="true">2</span>
              <h3>A comunidade aprova</h3>
              <p>Duas carteiras diferentes autorizam o uso do valor.</p>
              <div className="aj-journey-people"><span>Responsável pela campanha</span><span>Representante da comunidade</span></div>
            </li>
            <li>
              <span className="aj-journey-step" aria-hidden="true">3</span>
              <h3>O projeto recebe</h3>
              <p>O contrato libera o valor. O comprovante fica na página da campanha.</p>
            </li>
          </ol>
          <p className="aj-journey-note"><Icon name="search" />Você acompanha cada transação pela página pública, sem precisar entrar.</p>
        </div>
      </section>
      <section className="aj-about" id="sobre" aria-labelledby="aj-about-title">
        <div className="aj-about-heading">
          <h2 id="aj-about-title">O que é o Ajuri</h2>
          <p>Uma biblioteca no bairro, uma oficina ou uma reforma. O Ajuri ajuda grupos a organizar o que querem fazer e a prestar contas a quem participa.</p>
        </div>
        <div className="aj-about-copy">
          <p><strong>Quer apoiar?</strong> Conheça o projeto, veja a meta e acompanhe o histórico pela página pública. Para contribuir pelo cofre, conecte sua carteira.</p>
          <p><strong>Quer organizar?</strong> Crie uma conta, conte sua ideia e configure as duas carteiras que vão aprovar o uso do dinheiro. A campanha fica pública depois da ativação na Cardano.</p>
          <p><strong>Quer conferir as contas?</strong> Consulte os registros e abra as transações confirmadas. Você pode acompanhar uma campanha sem entrar em uma conta.</p>
        </div>
      </section>
      <section className="aj-history" id="historia" aria-labelledby="aj-history-title">
        <div className="aj-history-name">
          <BrandMark className="aj-history-mark" />
          <h2 id="aj-history-title">Nossa história</h2>
          <p>Ajuri é uma palavra de origem tupi, usada no Amazonas com o sentido de mutirão: pessoas que se juntam para ajudar em uma tarefa.</p>
          <a href="https://michaelis.uol.com.br/palavra/dM7V/ajuri/" target="_blank" rel="noreferrer">A origem do nome no dicionário Michaelis</a>
        </div>
        <div className="aj-history-copy">
          <h3>Da ajuda coletiva à confiança de quem doa</h3>
          <p>O projeto começou com a ideia de aproximar duas coisas: a vontade de ajudar e a possibilidade de acompanhar o que acontece com cada contribuição.</p>
          <p>Escolhemos o nome Ajuri porque ele se conecta a esse jeito de fazer junto. Uma campanha nasce de uma necessidade da comunidade e ganha força quando outras pessoas participam.</p>
          <p>A blockchain entrou para dar mais transparência a esse caminho. Na Cardano, os registros publicados podem ser conferidos por qualquer pessoa. No cofre, o contrato exige duas aprovações antes de liberar o valor para a campanha.</p>
          <p>É essa ideia que estamos colocando em prática: doar, decidir em comunidade e prestar contas a quem ajudou.</p>
        </div>
      </section>
      <section className="aj-method" id="metodo" aria-labelledby="aj-method-title">
        <div className="aj-method-intro">
          <h2 id="aj-method-title">Como funciona uma campanha</h2>
          <p>Veja como criar uma campanha e acompanhar o uso dos recursos.</p>
        </div>
        <div className="aj-method-steps">
          <div><span>1</span><h3>Conte a ideia</h3><p>Descreva o projeto, diga onde ele acontece e informe quanto a comunidade precisa arrecadar. Você pode adicionar uma foto de capa.</p></div>
          <div><span>2</span><h3>Publique a campanha</h3><p>Configure o cofre e indique quem dará a segunda aprovação. A campanha aparece no catálogo após a confirmação da Cardano.</p></div>
          <div><span>3</span><h3>Acompanhe o apoio</h3><p>Quem apoia pode ver os depósitos no cofre. O valor só pode ser liberado após a aprovação da pessoa responsável e de uma representante da comunidade.</p></div>
        </div>
      </section>
      <section className="aj-note" id="registro" aria-labelledby="aj-registro-title">
        <BrandMark className="aj-note-brand" />
        <div>
          <h2 id="aj-registro-title">Como conferir as contas</h2>
          <p>O histórico da campanha mostra as contribuições, as despesas e as decisões registradas. Quando um registro é publicado na Cardano, você pode conferir a prova de publicação.</p>
          <p>Os pagamentos em reais são conferidos e registrados pela equipe da campanha. O cofre da Cardano usa tADA, sem valor monetário.</p>
        </div>
        <a href="/campanhas/biblioteca#transparencia">Ver o histórico da Biblioteca</a>
      </section>
      <section className="aj-stories" id="iniciativas" aria-labelledby="aj-stories-title">
        <div className="aj-projects-heading">
          <h2 id="aj-stories-title">Projetos</h2>
          <p>Conheça projetos inspirados em iniciativas comunitárias.</p>
        </div>
        <div className="aj-story-list">
          <article className="aj-story">
            <div className="aj-story-image"><img src={libraryPhoto.image} alt="" loading="lazy" width="1600" height="1200" /></div>
            <div className="aj-story-copy">
              <span className="aj-story-index">Jardim Aurora</span>
              <h3>Biblioteca de bairro para todo mundo</h3>
              <p>Uma sala de leitura aberta a crianças, jovens e adultos do bairro.</p>
              <a className="aj-story-link" href="/campanhas/biblioteca" onClick={onOpenCampaign} aria-label="Ver campanha: Biblioteca de bairro para todo mundo">
                Ver campanha <Icon name="arrow" />
              </a>
            </div>
          </article>
          {exampleProjects.map(project => <article className="aj-story" key={project.id}>
            <div className="aj-story-image"><img src={project.image} alt="" loading="lazy" width="1600" height="1200" /></div>
            <div className="aj-story-copy">
              <span className="aj-story-index">{project.place}</span>
              <h3>{project.title}</h3>
              <p>{project.description}</p>
              <a className="aj-story-link" href={exampleProjectPage(project.id)} onClick={onOpenCampaign} aria-label={`Ver campanha: ${project.title}`}>
                Ver campanha <Icon name="arrow" />
              </a>
            </div>
          </article>)}
        </div>
      </section>
    </main>
    <footer className="aj-footer"><span className="aj-footer-brand"><BrandSignature /></span><span>Campanhas de comunidade</span><a href="/campanhas/criar" onClick={onCreate}>Começar uma campanha</a></footer>
  </div>
}
