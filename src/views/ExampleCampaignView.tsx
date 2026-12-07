import type { ExampleProject } from '../domain/exampleProjects'
import { money } from '../domain/finance'
import { CampaignComments } from './CampaignComments'
import { CampaignSpending } from './CampaignSpending'
import { ProjectMilestone } from './ProjectExample'
import './exampleCampaign.css'

export function ExampleCampaignView({ project }: { project: ExampleProject }) {
  const raised = project.contributions.reduce((total, contribution) => total + contribution.amount, 0)
  const remaining = Math.max(project.goal - raised, 0)
  const percent = Math.round(raised / project.goal * 100)

  return <article className="public-campaign page example-campaign">
    <a className="back-to-discovery" href="/#iniciativas">← Voltar aos projetos</a>
    <header className="public-campaign-heading">
      <div>
        <span className="workspace-kicker">{project.category} · {project.place}</span>
        <h1>{project.title}</h1>
        <p>{project.description}</p>
      </div>
      <figure className="example-campaign-photo">
        <img src={project.image} alt="" width="1600" height="1200" />
        <figcaption>
          Foto de referência. {project.photoCredit ? <>
            <a href={project.sourceUrl} target="_blank" rel="noreferrer">{project.photoCredit.author}</a>
            {' · '}<a href={project.photoCredit.licenseUrl} target="_blank" rel="noreferrer">{project.photoCredit.license}</a>.
          </> : <><a href={project.sourceUrl} target="_blank" rel="noreferrer">Ver em {project.source}</a>.</>}
        </figcaption>
      </figure>
    </header>
    <nav className="example-campaign-nav" aria-label="Nesta campanha">
      <a href="#visao-geral">Visão geral</a>
      <a href="#transparencia">Uso do dinheiro</a>
      <a href="#andamento">Andamento</a>
      <a href="#comentarios">Comentários</a>
    </nav>
    <div className="public-campaign-layout example-campaign-overview" id="visao-geral">
      <section className="campaign-story" aria-labelledby="example-overview-title">
        <h2 id="example-overview-title">Sobre a campanha</h2>
        <p>{project.overview}</p>
        <h3>O que o apoio viabiliza</h3>
        <ul className="example-campaign-deliverables">
          {project.deliverables.map(item => <li key={item}>{item}</li>)}
        </ul>
      </section>
      <aside className="public-support example-campaign-funding" aria-labelledby="example-funding-title">
        <h2 id="example-funding-title">Arrecadação</h2>
        <strong>{money(raised)}</strong>
        <p>de {money(project.goal)} de meta</p>
        <progress value={raised} max={project.goal} aria-label="Progresso ilustrativo da arrecadação" />
        <dl className="example-campaign-stats">
          <div><dt>Da meta</dt><dd>{percent}%</dd></div>
          <div><dt>Faltam</dt><dd>{money(remaining)}</dd></div>
        </dl>
        <a className="button secondary" href="#transparencia">Ver como o dinheiro é usado</a>
        <small>Os valores e as aprovações são ilustrativos.</small>
      </aside>
    </div>
    <CampaignSpending
      id="transparencia"
      raised={raised}
      paid={project.expenses}
      planned={[
        {
          ...project.nextPurchase,
          description: project.activity.task,
          status: project.activity.approved ? 'Aprovado, a pagar' : 'Em aprovação',
        },
        ...project.plannedExpenses,
      ]}
      note="Valores e compras ilustrativos."
    />
    <details className="example-campaign-sources">
      <summary>De onde veio o dinheiro</summary>
      <dl className="example-campaign-ledger" aria-label="Registros de apoio simulados">
        {project.contributions.map(({ description, amount }) => <div key={description}>
          <dt>{description}</dt><dd>{money(amount)}</dd>
        </div>)}
        <div className="example-campaign-total"><dt>Total arrecadado</dt><dd>{money(raised)}</dd></div>
      </dl>
    </details>
    <section className="example-campaign-section" id="andamento" aria-labelledby="example-activity-title">
      <h2 id="example-activity-title">Andamento</h2>
      <ProjectMilestone {...project.activity} />
    </section>
    <CampaignComments key={project.id} campaign={project.id} exampleComments={project.activity.comments} />
  </article>
}
