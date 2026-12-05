# Ajuri

Projeto final de **Projetos Transversais 1**, 2º semestre de 2026.

Autor: **Victor Guimarães**. Professora: **Claudia Abbas**.

O Ajuri é uma plataforma de financiamento coletivo para projetos comunitários. A ideia vem do mutirão: reunir pessoas para tirar um projeto do papel e acompanhar o que foi feito com as contribuições.

O projeto busca facilitar a prestação de contas de iniciativas comunitárias: quem contribui precisa conseguir acompanhar o destino do dinheiro. O programa recebe cadastros de campanhas, contribuições, propostas de despesas, documentos e votos. Organiza esses registros no banco, calcula os totais e consulta as confirmações na Cardano. A interface apresenta o catálogo, os saldos, o histórico e os comprovantes públicos.

Quem organiza cadastra a campanha, define a meta e apresenta as despesas. Quem apoia pode doar, acompanhar os registros e, quando selecionado, votar nas despesas. Nas campanhas novas, as doações ficam em um cofre controlado por contrato na Cardano. Cada despesa precisa da aprovação de dois grupos de doadores antes do pagamento ao fornecedor.

Este projeto usa a **Preprod**, rede de testes da Cardano. As transferências usam **tADA, sem valor monetário**. A conversão para reais serve para facilitar a leitura dos valores na apresentação.

## Instalação

A execução foi verificada em **Ubuntu 26.04.1 LTS**, usando **Bash**. As sequências Bash abaixo se referem a esse ambiente. O projeto também é verificado em Linux pelo GitHub Actions. Windows e macOS não foram testados nesta entrega; o comando PowerShell abaixo é apenas uma alternativa de instalação do Bun.

Você precisa de **Git**, **Bun 1.4.4** e um navegador. Essa é a versão do Bun usada pelo projeto e pelo GitHub Actions. O backend usa o SQLite incluído no Bun; não precisa instalar um banco separado. Aiken só é necessário para recompilar ou testar os contratos.

Se ainda não tiver o Bun, siga a [instalação oficial](https://bun.sh/docs/installation). No Linux ou macOS:

```bash
curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.4"
```

No Ubuntu, o instalador do Bun também precisa de `unzip` (`sudo apt install unzip`). No Windows, use o PowerShell, conforme a [documentação do Bun](https://bun.sh/docs/installation#installing-older-versions):

```powershell
iex "& {$(irm https://bun.com/install.ps1)} -Version 1.4.4"
```

Abra outro terminal e confira `git --version` e `bun --version`. Para clonar e instalar as dependências, no **Ubuntu / Bash**:

```bash
git clone https://github.com/victorhugoguimaraes/ajuri.git
cd ajuri
bun install --frozen-lockfile
```

As dependências do site e suas versões testadas estão listadas em [requirements.txt](requirements.txt). Como a aplicação é TypeScript, elas são instaladas pelo Bun a partir de `package.json` e `bun.lock`. O `requirements.txt` também contém as bibliotecas Python usadas apenas na exportação opcional dos PDFs; essa parte é instalada com `pip`, como explicado adiante.

Para iniciar, na raiz do projeto, em **Ubuntu / Bash**:

```bash
bun run dev
```

Abra **[http://localhost:5173](http://localhost:5173)**. O comando instala as dependências usando `bun.lock`, cria `.env` a partir de `.env.example` se ele não existir e inicia o site e a API. Na primeira execução, o banco recebe os dados de demonstração.

### Exemplo de uso e resultado esperado

Com `bun run dev` aberto no terminal, acesse `http://localhost:5173/api/health` pelo navegador. Em uma instalação nova, sem chave Blockfrost, a resposta esperada é:

```json
{"ok":true,"network":"preprod","providerConfigured":false}
```

Isso confirma que a API iniciou e está usando a Preprod, ainda sem acesso configurado ao provedor. Em seguida, abra a página inicial, escolha a Biblioteca e entre na gestão com os dados de teste abaixo. O resultado esperado é visualizar a campanha de demonstração e seus registros. Esse percurso não exige carteira nem envia transações.

### Primeiro acesso

Para conhecer o projeto, abra o catálogo, escolha a Biblioteca e veja a campanha, as despesas e os registros de transparência. Você pode navegar sem conectar uma carteira. Crie uma conta em **Entrar** para comentar e preparar sua própria campanha; a publicação de uma campanha nova depende da ativação do cofre na rede de testes.

Para abrir o gerenciamento da Biblioteca, entre com **usuário `admin` e senha `admin`**. A senha pode ser alterada em `AJURI_ADMIN_PASSWORD` no `.env`. Para encerrar a aplicação, use `Ctrl+C` no terminal.

### Se não abrir

- Use `http://localhost:5173`, inclusive para fazer login. O endereço `127.0.0.1` é tratado como outra origem e as operações de escrita são recusadas na configuração padrão.
- As portas **5173** e **3001** precisam estar livres. Se outra instância estiver aberta, encerre-a com `Ctrl+C` antes de iniciar novamente.
- Se precisar mudar as portas, ajuste `WEB_PORT`, `API_PORT` e `APP_ORIGIN` no `.env`. Por exemplo: `WEB_PORT=5174`, `API_PORT=3002` e `APP_ORIGIN=http://localhost:5174`. Reinicie o projeto e use o novo endereço.
- Se a rede de testes não estiver configurada, o site continua disponível, mas as operações Cardano ficam indisponíveis. Isso não impede a navegação pelo material demonstrativo.

## Configuração e serviços externos

O comando de desenvolvimento cria o `.env` usando [.env.example](.env.example). Para navegar e testar o login local, os valores iniciais são suficientes. As configurações são:

- `APP_ORIGIN`: endereço usado no navegador, inicialmente `http://localhost:5173`, sem barra no final. `WEB_PORT` e `API_PORT` definem as portas do site e da API.
- `DATABASE_PATH`: caminho do SQLite, inicialmente `data/ajuri.sqlite`, relativo à raiz. Para um caminho personalizado, crie a pasta de destino antes de iniciar.
- `AJURI_ADMIN_PASSWORD`: senha da gestão da Biblioteca. O valor `admin` é exclusivo da demonstração local; o usuário é `admin`.
- `CARDANO_NETWORK`: rede de testes, `preprod` por padrão; também aceita `preview`. `BLOCKFROST_PROJECT_ID` recebe a chave do projeto Blockfrost dessa mesma rede, somente no servidor.
- `CARDANO_OWNER_KEY_HASH`: hash público opcional da chave responsável pelas publicações. Se não for preenchido, o fluxo usa a carteira selecionada na primeira publicação.
- `AJURI_AUDIT_LOCAL_WALLET`: `1` habilita a carteira local de testes para publicar provas de integridade; `0` desabilita. O exemplo usa `1` em execução local.
- `AJURI_PREPROD_MNEMONIC` e `AJURI_PREVIEW_MNEMONIC`: frases de recuperação opcionais de carteiras de testes. Deixe vazias para a API gerar os arquivos privados em `data/`. Nunca publique frases reais no GitHub.
- `AJURI_VAULT_LOCAL_DEMO`: `1` habilita as duas carteiras locais do cofre anterior; `0` é o padrão. Como alternativa ao modo local, `AJURI_VAULT_ORGANIZER_ADDRESS` e `AJURI_VAULT_COMMUNITY_ADDRESS` recebem dois endereços públicos distintos. Não combine as duas opções.
- `AJURI_BADGES_ENABLED`: `1` habilita a emissão de NFTs de conquistas; `0` é o padrão. A emissão e o modo de cofre local exigem Blockfrost configurada e carteiras abastecidas com tADA.

A **Blockfrost** consulta e transmite transações Cardano. A **API pública da Coinbase** fornece a cotação ADA/BRL, sem chave; uma falha nessa consulta pode impedir operações que precisam converter reais em tADA. A **Lace**, ou outra carteira compatível com CIP-30, assina as operações feitas por extensão. A opção MetaMask usa o conector Cardano da **NuFi**. Esses recursos exigem internet; imagens e fontes externas também podem depender dela. Não há cobrança ou integração bancária para Pix.

### Habilitar as doações na Cardano

O site abre sem uma chave Blockfrost. Para consultar a rede e enviar transações, crie um projeto **Preprod** na [Blockfrost](https://blockfrost.io/) e preencha o `.env`:

```dotenv
CARDANO_NETWORK=preprod
BLOCKFROST_PROJECT_ID=sua-chave-preprod
```

Reinicie `bun run dev`. Instale a [Lace](https://www.lace.io/), selecione a Preprod e abasteça sua carteira com tADA pelo [faucet oficial](https://docs.cardano.org/cardano-testnets/tools/faucet). Ao doar, confira o endereço, o valor e a taxa antes de assinar na extensão. O Ajuri atualiza o histórico quando encontra a confirmação na rede.

Uma instalação nova começa com banco e carteiras próprios. O clone não inclui a chave Blockfrost, o saldo ou os registros privados de outra máquina. As opções de carteira local e a preparação da apresentação estão no [roteiro de demonstração](docs/demonstracao-cardano.md).

## O que está implementado

- Catálogo de campanhas, cadastro de contas, comentários e criação de projetos.
- Doação à Biblioteca pela Lace ou por envio ao endereço, com consulta automática da confirmação e aviso lateral de primeira doação.
- Cofres das campanhas novas com vários doadores, sorteio de dois grupos de três a cinco participantes, votação por despesa, pagamento parcial e devoluções.
- Histórico de eventos com hashes SHA-256 e publicação de provas de integridade na Cardano.
- Gerenciamento da Biblioteca, registros financeiros e exportação em CSV.

A Biblioteca mantém também o cofre anterior de demonstração, com depósito fixo de 10 tADA e duas carteiras aprovadoras. Esse fluxo é separado da doação direta e dos cofres novos.

Os doadores com nomes preparados, os apoios das propostas e os comentários ilustrativos são dados de apresentação. Em “O caminho do dinheiro”, a arrecadação acompanha as doações confirmadas; os R$ 200 em gastos e R$ 750 em compras previstas são demonstrativos. O saldo após esses gastos é uma projeção, não o saldo da carteira na rede.

## Como o projeto funciona

**React e TypeScript** compõem a interface, servida pelo **Vite**. A API roda em **Bun** e guarda contas, campanhas e documentos no **SQLite**. O **Mesh SDK** monta as transações e a **Blockfrost** permite consultar e enviar operações à Cardano.

A **CIP-30** faz a comunicação com a carteira. Os contratos são escritos em **Aiken**, compilados para Plutus V3 e reutilizados por referência com a **CIP-33**. O contrato verifica as condições do pagamento; a comunidade continua responsável por conferir documentos e entregas.

```text
src/           interface, componentes e tipos
server/        API, banco e integração com a rede
contracts/     contratos Aiken, testes e blueprint usado pelo site
public/        imagens e identidade visual
scripts/       execução e verificações auxiliares
docs/          explicações técnicas e demonstração na rede de testes
apresentacao/  slides, roteiro e fontes da apresentação
```

O comando principal entra por `scripts/dev.ts`, que inicia `server/index.ts` (API) e o Vite. A página `index.html` carrega `src/main.tsx`, entrada da interface React.

Na raiz ficam a configuração do projeto, o modelo `.env.example` e o `bun.lock`, que fixa as versões instaladas. Os testes permanecem junto do código que verificam. A automação de verificação fica em `.github/workflows/ci.yml`.

O blueprint `contracts/plutus.json` já está no repositório. Os diretórios `node_modules/`, `dist/` e `data/` são gerados localmente e não precisam ser enviados ao GitHub. Preserve `.env` e `data/` ao trocar de máquina se quiser manter suas carteiras e o histórico.

## Gerar os PDFs da apresentação (opcional)

Os PDFs já estão em `apresentacao/`; não é preciso instalar Python para rodar o site. Para trabalhar na exportação, foram verificadas a instalação das bibliotecas e a importação do exportador com **Python 3.14.4**. No **Ubuntu / Bash**, use um ambiente separado:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
```

O `requirements.txt` fixa ReportLab e suas dependências nas versões verificadas. Para exportar, é necessário também um navegador Chromium ou Chrome instalado. Os comandos e as fontes estão em [apresentacao/README.md](apresentacao/README.md).

## Verificações

Na raiz do projeto, em **Ubuntu / Bash**:

```bash
bun test
bun run check:server
bun run build
```

Para testar ou recompilar os contratos, instale **Aiken 1.1.24** e execute no **Ubuntu / Bash**, a partir da raiz:

```bash
cd contracts
```

Dentro de `contracts/`:

```bash
aiken fmt --check
aiken check -D
aiken build
```

Os testes automáticos usam dados temporários e provedores simulados. Não precisam de chave Blockfrost nem enviam transações. O [GitHub Actions](.github/workflows/ci.yml) executa as verificações da aplicação e dos contratos.

## Documentação e apresentação

- [Arquitetura](docs/arquitetura.md) e [endpoints da API](docs/api.md).
- [Contas, carteiras e conquistas](docs/arquitetura.md#contas-carteiras-e-conquistas).
- [Contratos e protocolo Cardano](docs/cardano.md).
- [Demonstração na Preprod](docs/demonstracao-cardano.md).
- [Slides em PDF](apresentacao/Ajuri.pdf) e [roteiro de fala](apresentacao/Roteiro-Ajuri.pdf).
- [Fontes e exportação dos slides](apresentacao/README.md).

A aplicação foi preparada para execução local. Ainda não há recuperação automática de reorganizações profundas da rede nem unicidade global dos IDs de campanha por NFT. Algumas fotos e fontes carregam de serviços externos; os créditos aparecem nas páginas e nos arquivos que as utilizam.
