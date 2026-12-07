import type { View } from '../domain/models'
import { PageHeader } from '../ui/Shared'
import { money } from '../domain/finance'
import { useBackend } from '../backend/BackendContext'

export function OverviewView({ confirmed, pending, expenses, onNav }: { confirmed: number; pending: number; expenses: number; onNav: (view: View, fragment?: string) => void }) {
  const { state } = useBackend()
  const goal = state.campaign.goal
  const progress = Math.min(100, Math.round(confirmed / goal * 100))
  return <div className="page workspace-page overview-page">
    <PageHeader illustration="doacao" title="Visão geral" description="Veja como anda a campanha da biblioteca e o que falta fazer." />
    <div className="overview-columns">
      <section className="overview-task-list" aria-labelledby="tasks-title">
        <div className="overview-section-title"><h2 id="tasks-title">Tarefas da campanha</h2></div>
        <button onClick={() => onNav('campaign', 'contribuicoes')}><span><strong>Revisar contribuições</strong><small>{pending > 0 ? 'Há contribuições para conferir.' : 'Consulte as contribuições registradas.'}</small></span><b aria-hidden="true">↗</b></button>
        <button onClick={() => onNav('governance')}><span><strong>Ver propostas da comunidade</strong><small>Veja o que está em discussão e registre seu apoio.</small></span><b aria-hidden="true">↗</b></button>
        <button onClick={() => onNav('finance')}><span><strong>Ver prestação de contas</strong><small>Veja o que entrou, o que foi gasto e quanto sobrou.</small></span><b aria-hidden="true">↗</b></button>
        <button onClick={() => onNav('publications')}><span><strong>Publicar na Cardano</strong><small>Envie os registros à Cardano e veja quando forem confirmados.</small></span><b aria-hidden="true">↗</b></button>
      </section>
      <aside className="overview-note"><h2>Sobre os valores</h2><p>As contribuições só entram no saldo depois que a comunidade confirma o recebimento.</p></aside>
    </div>
    <section className="overview-feature" aria-labelledby="featured-campaign"><div className="overview-feature-main"><span className="workspace-kicker">Campanha em andamento</span><h2 id="featured-campaign">Biblioteca do Jardim Aurora</h2><p>O próximo passo é equipar a sala de leitura com estantes, livros e uma mesa para as oficinas.</p><button onClick={() => onNav('campaign')}>Gerenciar campanha <span aria-hidden="true">↗</span></button></div><div className="overview-feature-aside"><span>Meta da campanha</span><strong>{money(goal)}</strong><div className="overview-bar" role="img" aria-label={`${progress}% da meta confirmada`}><span style={{ width: `${progress}%` }} /></div><p><b>{money(confirmed)}</b> confirmados até agora</p><small>A equipe confere os recebimentos antes de confirmar.</small></div></section>
    <section className="overview-ledger" aria-label="Resumo da comunidade"><div><span>Contribuições confirmadas</span><strong>{money(confirmed)}</strong><p>Valores que a equipe já conferiu</p></div><div><span>Aguardando conferência</span><strong>{money(pending)}</strong><p>Valores que a equipe ainda vai conferir</p></div><div><span>Saldo registrado</span><strong>{money(confirmed - expenses)}</strong><p>Contribuições confirmadas menos despesas registradas</p></div></section>

  </div>
}
