import type { CampaignCategory } from './campaigns'

type ProjectExpense = { description: string; detail: string; amount: number }

export type ExampleComment = { name: string; role: string; body: string }

export type ProjectExampleData = {
  task: string
  update: string
  approved: boolean
  comments: ExampleComment[]
}

export type ExampleProject = {
  id: string
  place: string
  category: CampaignCategory
  title: string
  description: string
  image: string
  source: string
  sourceUrl: string
  photoCredit?: { author: string; license: string; licenseUrl: string }
  overview: string
  deliverables: string[]
  goal: number
  contributions: { description: string; amount: number }[]
  expenses: ProjectExpense[]
  nextPurchase: Omit<ProjectExpense, 'description'>
  plannedExpenses: ProjectExpense[]
  activity: ProjectExampleData
}

export const exampleProjects: ExampleProject[] = [
  {
    activity: {
      task: 'Equipar a cozinha de apoio',
      update: 'O grupo está comparando os orçamentos de fogão e utensílios para voltar a preparar as refeições no bairro.',
      approved: false,
      comments: [
        { name: 'Ana', role: 'Organização', body: 'Já temos dois orçamentos para o fogão. Vamos conferir a instalação antes de fechar a compra.' },
        { name: 'Pedro', role: 'Comunidade', body: 'Conseguimos uma equipe para limpar e organizar a cozinha no fim de semana.' },
      ],
    },
    id: 'enchentes',
    overview: 'Neste cenário, moradores se juntam para reabrir uma cozinha de apoio. A próxima compra equipa o espaço para que os voluntários possam voltar a preparar refeições.',
    deliverables: [
      'Fogão com instalação revisada',
      'Panelas e utensílios para a cozinha',
      'Material de limpeza e organização',
    ],
    goal: 8000,
    contributions: [
      { description: 'Mutirão do bairro', amount: 2400 },
      { description: 'Almoço solidário', amount: 1800 },
      { description: 'Apoios de moradores', amount: 1250 },
    ],
    expenses: [
      { description: 'Limpeza da cozinha', detail: 'Materiais para o primeiro mutirão de limpeza.', amount: 680 },
      { description: 'Reparos na cozinha', detail: 'Conserto da pia e revisão das tomadas.', amount: 1120 },
    ],
    nextPurchase: { detail: 'Fogão e instalação para retomar o preparo das refeições.', amount: 3600 },
    plannedExpenses: [
      { description: 'Panelas e utensílios', detail: 'Peças para preparar e servir as refeições.', amount: 1600 },
      { description: 'Insumos para a reabertura', detail: 'Primeira compra de alimentos e materiais de higiene.', amount: 1000 },
    ],
    place: 'Rio Grande do Sul',
    category: 'Reconstrução',
    title: 'Reconstruir depois da água baixar',
    description: 'As enchentes passaram, e o trabalho de quem organizou abrigos, cozinhas e redes de apoio continuou.',
    image: 'https://upload.wikimedia.org/wikipedia/commons/1/1a/Opera%C3%A7%C3%A3o_Abrigo_pelo_Mar_-_RS_%2853702090677%29.jpg',
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Opera%C3%A7%C3%A3o_Abrigo_pelo_Mar_-_RS_(53702090677).jpg',
  },
  {
    activity: {
      task: 'Comprar material para a cisterna',
      update: 'A comunidade definiu o local da cisterna e está organizando a entrega dos materiais para a construção.',
      approved: true,
      comments: [
        { name: 'Rosa', role: 'Organização', body: 'Conferimos a lista de materiais com a equipe que vai construir a cisterna.' },
        { name: 'José', role: 'Comunidade', body: 'O acesso para o caminhão já está combinado. Podemos receber o material na associação.' },
      ],
    },
    id: 'agua',
    overview: 'Neste cenário, a associação reúne materiais para construir uma cisterna de uso coletivo. Ela vai armazenar água da chuva para ajudar as famílias na época seca.',
    deliverables: [
      'Materiais para construir a cisterna',
      'Calhas e tubulação para captar a água',
      'Mutirão de instalação e oficina de cuidados',
    ],
    goal: 12000,
    contributions: [
      { description: 'Feira da associação', amount: 3200 },
      { description: 'Apoios de famílias', amount: 2800 },
      { description: 'Arrecadação do mutirão', amount: 2400 },
    ],
    expenses: [
      { description: 'Levantamento do terreno', detail: 'Medições e transporte da equipe para definir o local.', amount: 1200 },
      { description: 'Preparação da base', detail: 'Nivelamento e materiais para a fundação.', amount: 1800 },
    ],
    nextPurchase: { detail: 'Cimento, blocos e impermeabilização para construir o reservatório.', amount: 5200 },
    plannedExpenses: [
      { description: 'Calhas e tubulação', detail: 'Conduzem a água da chuva até a cisterna.', amount: 2300 },
      { description: 'Instalação e oficina', detail: 'Montagem e orientação para manter a água armazenada.', amount: 1500 },
    ],
    place: 'Ceará',
    category: 'Água',
    title: 'Cuidar da água no sertão',
    description: 'Quem vive no sertão conhece de perto os desafios de guardar e dividir a água na época da seca.',
    image: 'https://upload.wikimedia.org/wikipedia/commons/6/6f/Seca_do_sert%C3%A3o.jpg',
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Seca_do_sert%C3%A3o.jpg',
  },
  {
    activity: {
      task: 'Adquirir equipamentos de manutenção',
      update: 'O grupo está organizando ferramentas e uma oficina para cuidar dos equipamentos de energia solar.',
      approved: false,
      comments: [
        { name: 'Luiza', role: 'Organização', body: 'Incluímos as ferramentas e os equipamentos de proteção no orçamento da oficina.' },
        { name: 'Carlos', role: 'Comunidade', body: 'Quero participar da oficina para ajudar na manutenção dos painéis.' },
      ],
    },
    id: 'energia',
    overview: 'Neste cenário, a comunidade organiza a manutenção dos painéis solares. A ideia é reunir as ferramentas e preparar moradores para cuidar dos equipamentos no dia a dia.',
    deliverables: [
      'Ferramentas para manutenção',
      'Equipamentos de proteção',
      'Oficina prática para os moradores',
    ],
    goal: 9600,
    contributions: [
      { description: 'Arrecadação da associação', amount: 2600 },
      { description: 'Apoios da comunidade', amount: 1800 },
      { description: 'Feira comunitária', amount: 1200 },
    ],
    expenses: [
      { description: 'Inspeção dos painéis', detail: 'Avaliação técnica para identificar as falhas.', amount: 720 },
      { description: 'Troca do cabeamento', detail: 'Reparo dos cabos que ligam os painéis ao sistema.', amount: 880 },
    ],
    nextPurchase: { detail: 'Ferramentas e proteção para os moradores cuidarem dos painéis.', amount: 4000 },
    plannedExpenses: [
      { description: 'Oficina prática', detail: 'Treinamento para inspeção e manutenção de rotina.', amount: 2200 },
      { description: 'Peças de reposição', detail: 'Conectores e itens para os próximos reparos.', amount: 1800 },
    ],
    place: 'Amazonas',
    category: 'Energia',
    title: 'Energia gerada na comunidade',
    description: 'Na Vila Limeira, moradores se organizaram para gerar a própria energia.',
    image: 'https://media.eco21.eco.br/2024/10/24268a90-vila-limeira-amazonia-rede-1-scaled.jpg',
    source: 'Eco21',
    sourceUrl: 'https://eco21.eco.br/sustentabilidade/comunidade-gera-propria-energia-com-autonomia-no-sul-do-amazonas/',
  },
  {
    id: 'horta',
    place: 'Diadema, SP',
    category: 'Outros',
    title: 'Uma horta para dividir a colheita',
    description: 'Moradores querem transformar um terreno do bairro em canteiros de hortaliças e temperos.',
    image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f4/CommunityGardening_S%C3%A3oPauloBrazil.jpg/960px-CommunityGardening_S%C3%A3oPauloBrazil.jpg',
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:CommunityGardening_S%C3%A3oPauloBrazil.jpg',
    photoCredit: { author: 'Laurenz.garbo', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' },
    overview: 'Neste cenário, vizinhos cuidam juntos dos canteiros. Parte da colheita vai para as famílias que participam e parte segue para a cozinha do bairro.',
    deliverables: ['Canteiros para hortaliças', 'Mudas e compostagem', 'Rega para os dias mais secos'],
    goal: 5400,
    contributions: [
      { description: 'Feira de trocas', amount: 1400 },
      { description: 'Apoio de vizinhos', amount: 900 },
      { description: 'Almoço coletivo', amount: 750 },
    ],
    expenses: [
      { description: 'Limpeza do terreno', detail: 'Luvas, sacos e retirada de entulho.', amount: 550 },
      { description: 'Análise do solo', detail: 'Amostras para orientar o preparo dos canteiros.', amount: 350 },
    ],
    nextPurchase: { detail: 'Madeira e terra para instalar os primeiros canteiros.', amount: 2000 },
    plannedExpenses: [
      { description: 'Mudas e sementes', detail: 'Hortaliças de ciclo curto para a primeira colheita.', amount: 900 },
      { description: 'Kit de rega', detail: 'Mangueiras e conexões para os canteiros.', amount: 1600 },
    ],
    activity: {
      task: 'Montar os canteiros',
      update: 'O terreno foi limpo e os vizinhos já definiram por onde começar o plantio.',
      approved: false,
      comments: [
        { name: 'Sueli', role: 'Organização', body: 'Marcamos dois canteiros perto da entrada para facilitar o acesso de quem tem dificuldade de locomoção.' },
        { name: 'Rafael', role: 'Comunidade', body: 'Consigo levar composto para o mutirão de sábado.' },
      ],
    },
  },
  {
    id: 'oficina-de-bicicletas',
    place: 'Recife, PE',
    category: 'Educação',
    title: 'Bicicletas de volta à rua',
    description: 'Uma oficina de bairro quer ajudar jovens a consertar bicicletas e aprender a fazer a manutenção.',
    image: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/Reparador_de_bicicletas_en_taller.jpg/960px-Reparador_de_bicicletas_en_taller.jpg',
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Reparador_de_bicicletas_en_taller.jpg',
    photoCredit: { author: 'AnatGutman', license: 'CC0 1.0', licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    overview: 'Neste cenário, mecânicos voluntários ensinam a ajustar freios, reparar pneus e reconhecer quando uma peça precisa ser trocada. A oficina acolhe bicicletas usadas doadas por moradores.',
    deliverables: ['Bancada e ferramentas compartilhadas', 'Peças para os primeiros consertos', 'Aulas práticas de manutenção'],
    goal: 6800,
    contributions: [
      { description: 'Passeio coletivo', amount: 1600 },
      { description: 'Apoios do bairro', amount: 1300 },
      { description: 'Feira de peças usadas', amount: 1050 },
    ],
    expenses: [
      { description: 'Preparo do espaço', detail: 'Iluminação e suportes para guardar as bicicletas.', amount: 700 },
      { description: 'Materiais de limpeza', detail: 'Escovas e produtos para recuperar as peças doadas.', amount: 350 },
    ],
    nextPurchase: { detail: 'Bancada, cavalete e chaves para os consertos.', amount: 2600 },
    plannedExpenses: [
      { description: 'Peças de reposição', detail: 'Câmaras, cabos e pastilhas de freio.', amount: 1600 },
      { description: 'Primeiras turmas', detail: 'Materiais de aula e equipamentos de proteção.', amount: 1550 },
    ],
    activity: {
      task: 'Equipar a bancada da oficina',
      update: 'As primeiras bicicletas doadas foram triadas. A bancada já foi aprovada e aguarda pagamento.',
      approved: true,
      comments: [
        { name: 'Lívia', role: 'Organização', body: 'Vamos começar pelas bicicletas que precisam só de ajustes de freio e troca de câmara.' },
        { name: 'Mateus', role: 'Comunidade', body: 'Posso ensinar a trocar um pneu na primeira turma.' },
      ],
    },
  },
  {
    id: 'mudas-no-bairro',
    place: 'Rio de Janeiro, RJ',
    category: 'Outros',
    title: 'Mais árvores no caminho da escola',
    description: 'Famílias e estudantes organizam um plantio de árvores nativas para trazer sombra às ruas do bairro.',
    image: 'https://upload.wikimedia.org/wikipedia/commons/9/9e/Floresta_dos_Atletas_02.jpg',
    source: 'Wikimedia Commons',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Floresta_dos_Atletas_02.jpg',
    photoCredit: { author: 'Marcos de Paula / Prefeitura do Rio de Janeiro', license: 'CC BY 3.0 BR', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/br/' },
    overview: 'Neste cenário, a comunidade mapeia os trechos sem sombra entre as casas e a escola. A campanha cobre o plantio e a rega durante os primeiros meses.',
    deliverables: ['Mudas de espécies nativas', 'Proteção para as árvores jovens', 'Rega organizada entre vizinhos'],
    goal: 7500,
    contributions: [
      { description: 'Bazar da escola', amount: 2100 },
      { description: 'Arrecadação das famílias', amount: 1200 },
      { description: 'Feira do bairro', amount: 900 },
    ],
    expenses: [
      { description: 'Levantamento do trajeto', detail: 'Visita técnica para escolher pontos adequados ao plantio.', amount: 850 },
      { description: 'Preparação dos berços', detail: 'Materiais para preparar os pontos já liberados.', amount: 650 },
    ],
    nextPurchase: { detail: 'Mudas adequadas às calçadas mapeadas e frete do viveiro.', amount: 3000 },
    plannedExpenses: [
      { description: 'Tutores e proteção', detail: 'Suportes para as árvores crescerem sem tombar.', amount: 1700 },
      { description: 'Rega inicial', detail: 'Materiais para cuidar das mudas na época seca.', amount: 1300 },
    ],
    activity: {
      task: 'Comprar mudas nativas',
      update: 'Os pontos da primeira etapa estão marcados. A comunidade está conferindo a lista de espécies com o viveiro.',
      approved: false,
      comments: [
        { name: 'Bia', role: 'Organização', body: 'A primeira quadra está pronta. Precisamos combinar a rega com quem mora perto.' },
        { name: 'Davi', role: 'Comunidade', body: 'Posso cuidar das três mudas na esquina durante a semana.' },
      ],
    },
  },
]

export function exampleProjectPage(id: string) {
  return `/campanhas/${id}`
}

export function findExampleProject(id: string) {
  return exampleProjects.find(project => project.id === id)
}
