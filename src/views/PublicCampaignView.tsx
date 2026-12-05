import { useState } from 'react'
import { LibraryPhoto, ProjectMilestone, libraryExample } from './ProjectExample'
import { CampaignVault } from './CampaignVault'
import { CampaignProof } from './CampaignProof'
import { useBackend } from '../backend/BackendContext'
import { money } from '../domain/finance'
import { CampaignComments } from './CampaignComments'
import { CampaignSpending } from './CampaignSpending'
import { LibraryDonation, tada, type LibraryDonationSummary } from './LibraryDonation'
import { Icon } from '../ui/Icon'

export function PublicCampaignView() {
  const {state}=useBackend()
  const [summary, setSummary] = useState<LibraryDonationSummary>()
  const goal = state.campaign.goal
  const estimatedReais = summary?.brlPerAda ? summary.totalLovelace / 1_000_000 * summary.brlPerAda : undefined
  const percent = estimatedReais === undefined ? undefined : estimatedReais / goal
  const supportCount = summary ? summary.count + summary.demonstrationCount : undefined
  return <div className="public-campaign page">
    <a className="back-to-discovery" href="/campanhas">← Todas as campanhas</a>
    <div className="public-campaign-heading"><div><span className="workspace-kicker">Educação no Jardim Aurora</span><h1>Biblioteca de bairro para todo mundo</h1><p>Uma sala de leitura aberta a crianças, jovens e adultos do bairro.</p></div><LibraryPhoto /></div>
    <CampaignVault area="support" beforeVault={() => <>
      <div className="public-campaign-layout">
        <article className="campaign-story">
          <span className="campaign-owner">C <span>Uma iniciativa do <strong>Coletivo Aurora</strong></span></span>
          <h2>Sobre a campanha</h2>
          <p>No Jardim Aurora, queremos abrir um espaço de leitura e encontro para crianças, jovens e adultos. A reforma já começou. O próximo passo é equipar a sala com estantes, livros e uma mesa grande para as oficinas.</p>
          <h2>O que a biblioteca terá</h2>
          <ul><li>Livros para todas as idades.</li><li>Estantes e mesas para ler, estudar e se encontrar.</li><li>Oficinas dadas por pessoas da comunidade.</li></ul>
        </article>
        <aside className="public-support library-support-card" aria-labelledby="library-support-title">
          <header className="library-support-header">
            <h2 id="library-support-title">Arrecadação</h2>
            <span className="status-pill">Cardano</span>
          </header>
          <div className="library-support-total">
            <strong>{summary ? estimatedReais === undefined ? tada(summary.totalLovelace)
              : <><span className="library-support-approx" aria-label="Aproximadamente">≈</span> {money(estimatedReais)}</> : '—'}</strong>
            <p>{summary ? <><span>{tada(summary.totalLovelace)}</span> confirmados na Cardano</> : 'Consultando as doações na Cardano…'}</p>
          </div>
          <div className="library-support-progress">
            <div><span>Meta ilustrativa de <strong>{money(goal)}</strong></span>
              {percent !== undefined && <strong>{percent.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 0 })}</strong>}</div>
            {estimatedReais !== undefined && <progress value={Math.min(estimatedReais, goal)} max={goal} aria-label="Progresso estimado da campanha em reais" />}
          </div>
          <div className="library-support-count"><Icon name="check" /><span>{supportCount === undefined ? 'Consultando doações' : `${supportCount} ${supportCount === 1 ? 'apoio registrado' : 'apoios registrados'}`}</span></div>
          <a className="button primary" href="#apoio">Doar para a Biblioteca <Icon name="arrow" /></a>
          <a className="button secondary" href="#contas">Ver como o dinheiro é usado</a>
          <small>Valor em reais estimado pela cotação de ADA. tADA não tem valor monetário.</small>
        </aside>
      </div>
      <nav className="example-campaign-nav library-campaign-nav" aria-label="Nesta campanha">
        <a href="#contas">Uso do dinheiro</a>
        <a href="#transparencia">Histórico da campanha</a>
        <a href="#campaign-comments">Comentários</a>
      </nav>
      <LibraryDonation onSummary={setSummary} />
    </>} />
    {estimatedReais === undefined ? <section id="contas" className="campaign-spending" aria-labelledby="contas-title">
      <h2 id="contas-title">O caminho do dinheiro</h2>
      <p role="status">Aguardando as doações confirmadas e a cotação para calcular os valores em reais.</p>
    </section> : <CampaignSpending
      id="contas"
      raised={estimatedReais}
      paid={[
        { description: 'Pintura da sala de leitura', detail: 'Demonstração: tinta e materiais para preparar o espaço.', amount: 120 },
        { description: 'Materiais para oficinas', detail: 'Demonstração: papel, lápis e materiais de leitura.', amount: 80 },
      ]}
      balanceLabel="Saldo após gastos demonstrativos"
      planned={[
        { description: 'Novas estantes para a sala de leitura', detail: 'Estantes baixas para facilitar o acesso aos livros.', amount: 350 },
        { description: 'Mais livros para o acervo', detail: 'Títulos para crianças, jovens e adultos.', amount: 250 },
        { description: 'Uma mesa para as oficinas', detail: 'Espaço para estudo e atividades em grupo.', amount: 150 },
      ]}
      note="Arrecadação confirmada na Cardano. Os R$ 200 em gastos são demonstrativos; o saldo abaixo desconta esses valores para a apresentação."
    />}
    <section className="library-example-activity" aria-labelledby="library-activity-title"><h2 id="library-activity-title">A vida da campanha</h2><p>Etapas da proposta de compra das estantes.</p><ProjectMilestone {...libraryExample} /></section>
    <CampaignProof />
    <CampaignComments campaign="aurora-biblioteca" exampleComments={libraryExample.comments} />
  </div>
}
