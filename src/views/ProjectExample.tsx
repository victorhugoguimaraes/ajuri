import type { ProjectExampleData } from '../domain/exampleProjects'
import { Icon } from '../ui/Icon'

export const libraryPhoto = {
  image: 'https://upload.wikimedia.org/wikipedia/commons/e/e1/New_interior_book_shelves_of_Kawempe_Community_Library_01.jpg',
  source: 'https://commons.wikimedia.org/wiki/File:New_interior_book_shelves_of_Kawempe_Community_Library_01.jpg',
}

export function LibraryPhoto() {
  return <figure className="library-photo">
    <img src={libraryPhoto.image} alt="Estantes com livros em uma biblioteca comunitária" width="4496" height="3000" loading="lazy" />
    <figcaption>Foto ilustrativa da biblioteca de Kawempe, por <a href={libraryPhoto.source} target="_blank" rel="noreferrer">Fiktube</a>. <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.</figcaption>
  </figure>
}

export const libraryExample: ProjectExampleData = {
  task: 'Comprar as estantes da sala de leitura',
  update: 'O grupo reuniu os orçamentos e escolheu estantes baixas para facilitar o acesso das crianças.',
  approved: false,
  comments: [
    { name: 'João', role: 'Comunidade', body: 'Posso ajudar na montagem no sábado. Vamos deixar espaço para as mesas de leitura também?' },
  ],
}

export function ProjectMilestone({ task, update, approved }: Omit<ProjectExampleData, 'comments'>) {
  return <div className="project-milestone">
    <p className="project-milestone-update">{update}</p>
    <div className="project-milestone-decision">
      <div className="project-milestone-heading">
        <h3>{task}</h3>
        <span>{approved ? '2 de 2 aprovações' : '1 de 2 aprovações'}</span>
      </div>
      <ul>
        <li><Icon name="check" /><span>Responsável pela campanha</span><strong>Aprovado</strong></li>
        <li><Icon name={approved ? 'check' : 'vote'} /><span>Representante da comunidade</span><strong>{approved ? 'Aprovado' : 'Em análise'}</strong></li>
      </ul>
      <p>{approved ? 'A compra foi aprovada. O pagamento ainda precisa ser registrado.' : 'A compra aguarda a segunda aprovação.'}</p>
    </div>
  </div>
}
