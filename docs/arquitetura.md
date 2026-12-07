# Arquitetura do Ajuri

O MVP oferece o catálogo público, campanhas criadas por usuários e a gestão da campanha da biblioteca. A gestão registra contribuições, despesas e apoios. A Cardano valida o uso dos cofres e guarda as provas de integridade das publicações. A conferência de despesas e comprovantes acontece no Ajuri.

```mermaid
flowchart LR
  UI[React: páginas públicas e gestão] -->|HTTP same-origin /api| API[Bun: sessão e autorização]
  API --> STORE[SQLite: registros e auditoria]
  API --> CHAIN[Fila de publicação Cardano]
  CHAIN --> MESH[Mesh: montagem de transações]
  MESH --> BF[Blockfrost na rede de testes]
  CHAIN --> SIGN[Assinatura local ou extensão CIP-30]
  BF --> VALIDATOR[Aiken: registro e cofre]
```

## Interfaces e responsabilidades

### Interface e domínio

`src/App.tsx` coordena as rotas e o estado lido do backend. A navegação usa History API e restaura a página ao voltar/avançar. `src/domain/api.ts` descreve o snapshot compartilhado; `src/domain/models.ts` contém os tipos do domínio, e `src/domain/finance.ts` calcula totais e progresso.

A interface usa `src/backend/client.ts` para ler o estado e enviar operações à API na mesma origem. `BackendContext` oferece leitura, atualização e mutação aos formulários. Sessões usam cookies HttpOnly. As chaves de assinatura de extensão ficam na carteira.

- `/` e `/campanhas` apresentam os projetos e levam às páginas de cada campanha. O catálogo combina campanhas publicadas e cenários ilustrativos. Os cenários ilustrativos têm despesas e conversas preparadas para a demonstração.
- `/entrar` e `/perfil` concentram conta, configurações, carteira e campanhas do usuário.
- `/campanhas/criar` e `/campanhas/configurar` cobrem cadastro e ativação do cofre. O projeto fica em rascunho até a confirmação da ativação.
- `/gestao`, `/gestao/campanha`, `/gestao/governanca`, `/gestao/financas` e `/gestao/publicacoes` atendem à operação da campanha da biblioteca.

### Autorização HTTP

`server/app.ts` expõe a interface HTTP e valida a origem de mutações. A gestão da biblioteca exige sessão de administração. Contas cadastradas podem criar campanhas próprias e publicar comentários. A autenticação do endereço de uma extensão usa um desafio CIP-8 de uso único e validade curta.

`server/index.ts` concentra a configuração e injeta `Store`, `Blockchain` e `LocalPreviewWallet` na implementação HTTP. O processo escuta somente no loopback. O Vite encaminha `/api` e bloqueia o acesso web a `.env`, arquivos de dados e código do servidor.

### Persistência e auditoria

`Store` é um módulo com interface pequena: `snapshot()`, `mutate()` e `events()`. Sua implementação concentra transações SQLite, validação monetária, mudança de estado e geração de eventos. As mutações do domínio e seu evento correspondente são gravados atomicamente.

Valores monetários são armazenados em centavos inteiros. Contribuições entram como pendentes e só podem ser confirmadas uma vez. Apoios têm chave única por proposta e administrador. Na demonstração, as propostas locais usam seis participantes e são aprovadas no encerramento com pelo menos metade dos apoios; não é um sistema de votos negativos ou de governança nativa Cardano.

Cada evento possui sequência, payload canônico, SHA-256 do registro, hash anterior e hash público do evento. O hash público usa a serialização `['ajuri:audit:v1', campaignId, sequence, kind, recordHash]`. O payload inclui a ligação com o evento anterior. Triggers impedem editar/remover o conteúdo dos eventos; a referência à transação é preenchida após reconciliação. Isso oferece rastreabilidade dentro da aplicação, sem impedir que alguém com acesso administrativo direto ao disco substitua o banco inteiro.

### Montagem e assinatura Cardano

`src/cardano/anchor.ts` consome o blueprint CIP-57 de `contracts/plutus.json` e monta as transações. A interface `AnchorWallet` permite adaptar tanto uma extensão quanto uma carteira local sem duplicar as regras do contrato.

`server/blockchain.ts` mantém a fila de eventos, a reserva de uma transação preparada e a associação canônica entre campanha e UTxO. Consulta os dados na rede configurada, valida o datum anterior e monta uma atualização por vez. O script não estabelece unicidade global de campaign IDs; essa associação é garantida pela implementação local, não por um token NFT.

O ciclo é `prepared → submitted → confirmed`. Se a validade acabar e o provedor responder que a transação está ausente, o job vira `expired`. Reenvio usa a mesma transação assinada. Não há confirmação baseada apenas em um hash enviado pelo cliente.

A primeira publicação guarda o script em um UTxO da carteira. A criação do estado deposita 2 tADA no contrato e separa 5 tADA na carteira para collateral. As atualizações usam o UTxO de referência via CIP-33. Cada atualização preserva o valor no contrato, exige a assinatura do responsável e avança a sequência exatamente em um. A seed local reside apenas em `data/<rede>-wallet.json` ou no `.env`; o adapter CIP-30 nunca recebe uma seed do usuário.

### Cofre e conquistas

`server/vault.ts` prepara e acompanha as operações do validador do cofre. Um depósito de 10 tADA fica no contrato até passar pela aprovação do responsável e de uma carteira da comunidade. O responsável assina a liberação. Após o prazo, quem depositou pode solicitar a devolução conforme as regras do contrato. O envio direto para o responsável segue o fluxo da carteira de quem apoia.

`server/achievements.ts` calcula as conquistas a partir dos comentários e dos apoios liberados que o Ajuri registrou. `server/donorBadges.ts` cuida da emissão dos NFTs. O perfil mostra as conquistas e as notificações. [Critérios e configuração](#contas-carteiras-e-conquistas)

## Testes e localidade

`server/app.test.ts` atravessa a interface HTTP e exercita os módulos com SQLite temporário e dependências de rede substituídas. A montagem de transações e o datum também possuem cenários locais. `src/domain/finance.test.ts` cobre os cálculos financeiros. Os testes Aiken chamam a implementação do spending handler, incluindo cenários de autorização e preservação de valor.

O CI não requer Blockfrost e não envia transações. `scripts/check-preview.ts` realiza leitura da rede e montagem com um UTxO sintético, sem transmissão. A confirmação de uma transação financiada é um teste separado, realizado com a carteira de testes.

## Pontos de atenção ao continuar

- Ao trocar de máquina, preserve o `.env` e o diretório privado `data/` para manter carteiras, banco e referências on-chain.
- Nova serialização de eventos exige versionar o protocolo de hash; não altere hashes já publicados.
- A confirmação atual considera inclusão em bloco. Recuperação automática de reorganizações profundas e unicidade via NFT não estão implementadas.
- O cofre anterior da Biblioteca aceita um depósito por etapa; as campanhas novas usam cofres de despesas com vários doadores. Mainnet e pagamentos Pix estão fora do escopo atual.

## Biblioteca na demonstração

A página pública usa o total de `library_donations` e a mesma cotação para o resumo e a prestação de contas. Os seis apoios de `presentationDonations` são identificados como demonstração e entram somente no contador de apoios, não no saldo confirmado na Cardano. Os R$ 200 em gastos e R$ 750 em compras previstas são ilustrativos. O saldo exibido após esses gastos é uma projeção, não o saldo da carteira.

As campanhas novas usam `ExpenseVault` para registrar doações e votos no estado do contrato. `ExpenseRecords` guarda despesas, anexos e sorteios; `expenseSelection` forma os grupos com uma lista fechada e o hash de um bloco futuro. O contrato verifica assinaturas, grupos publicados, votos únicos e as duas maiorias. A elegibilidade e a preparação do sorteio são verificadas pelo servidor.

`bun run dev` instala as dependências com lockfile congelado, cria o modelo de ambiente apenas quando necessário e inicia a API e o Vite no loopback. O Vite usa porta estrita para não mudar silenciosamente a origem permitida pela API.

## Contas, carteiras e conquistas

### Conta Ajuri

O cadastro usa nome, usuário e senha; não exige carteira. O formulário confirma a senha e permite mostrar ou ocultar o que foi digitado. A conta comum gerencia suas campanhas; a administração da apresentação continua separada.

As sessões usam cookies HttpOnly/SameSite=Strict, por oito horas. O navegador consulta a sessão ao voltar para a aba e periodicamente. Entrar, sair ou trocar a senha sincroniza as outras abas. O aviso entre abas contém somente um identificador aleatório; nenhuma senha, assinatura ou cookie é enviado ao armazenamento do navegador.

Configurações permite alterar a senha de contas comuns mediante a senha atual. Isso revoga as outras sessões e exige reconectar a carteira. A senha da administração de teste continua definida no servidor. Recuperação por e-mail não está implementada; não há serviço de e-mail configurado.

### Carteira Cardano

O mesmo seletor aparece no perfil, no cofre e nas publicações. Lace e MetaMask aparecem com logos oficiais e ações Conectar com Lace / Conectar com MetaMask. Outras extensões CIP-30 continuam disponíveis. O seletor tem instruções de instalação e conexão, seleção da rede e atualização das extensões instaladas.

A conexão pede autorização à extensão e uma assinatura CIP-8 gratuita. A API verifica a assinatura da chave de pagamento, origem, expiração e uso único do desafio. Conectar não transfere recursos. Antes de operações, o fluxo do cofre verifica novamente a conta e a rede da extensão.

O endereço pode continuar verificado após recarregar, mas a extensão deve ser reconectada para assinar no novo contexto. As conexões em memória são compartilhadas entre perfil e cofre. Ao sair ou trocar a conta, elas são apagadas. Sair enquanto a assinatura está aberta não restaura a conexão quando a janela responde.

Cookies da carteira usam `/api`, assim como os da conta. Cookies antigos de /api/vault são expirados para impedir que reapareçam como sessões visitantes. Desafios são consumidos atomicamente depois de verificar a assinatura, permitindo que uma saída concorrente os revogue.

### Rede

O servidor continua limitado a Preview e Preprod. A configuração de cofres aceita a rede de testes efetivamente configurada. Os textos não fixam Preprod quando o servidor usa Preview.

O networkId=0 da CIP-30 distingue testnet de mainnet, mas não comprova sozinho se a carteira está na Preview ou Preprod. O usuário deve selecionar a rede indicada; UTxOs e transações são consultados no provedor da rede configurada. Mainnet não é aceita.

### MetaMask

O Ajuri integra o Cardano Wallet Snap/NuFi via @nufi/dapp-client-core e @nufi/dapp-client-cardano. Os módulos e o widget carregam somente após escolher MetaMask. Preview usa https://wallet-preview-staging.nu.fi; Preprod usa https://wallet-testnet-staging.nu.fi, conforme os ambientes definidos em `src/cardano/metaMask.ts`. Nenhum fallback para Mainnet. Uma mudança de rede após inicialização exige recarregar a página. O widget abre explicitamente acima da navegação e é ocultado ao limpar a conexão da conta. Instalação do Snap, permissões e assinaturas são confirmadas pela pessoa na MetaMask. A assinatura CIP-30 segue a mesma verificação CIP-8 da Lace no servidor. Não existe ponte EVM, conversão de tokens ou uso de ETH como tADA.

Referências oficiais consultadas em 23/11/2026:

- [Lace e conector CIP-30](https://www.lace.io/faq)
- [Cardano CIP-30](https://cips.cardano.org/cip/CIP-30)
- [MetaMask Snaps](https://docs.metamask.io/snaps/learn/about-snaps/)
- [Cardano Wallet Snap/NuFi](https://nufi.gitbook.io/developer-docs/metamask-snap-cardano-wallet/instructions)


### Participar de uma campanha

Na página pública, **Escolher como apoiar** abre duas opções sem cadastro no Ajuri. Em **Conectar carteira para usar o cofre**, a conexão e a transação são confirmadas na extensão. Em **Enviar sem conectar**, copie o endereço da carteira responsável e faça um envio de tADA pelo app da sua carteira, na rede indicada. Um envio direto não passa pelas aprovações do cofre e não entra no histórico do cofre nem nas badges. A transação e seus endereços ficam públicos na Cardano.

Abra uma campanha publicada e selecione **Ver comentários da campanha**. A conversa é pública. Entre na sua conta para publicar uma mensagem de até 1.000 caracteres. Os comentários mais recentes aparecem primeiro, e **Mais comentários** carrega as mensagens anteriores.

Em **Meu perfil → Configurações**, você pode editar seu nome, escolher um apelido e enviar uma foto JPG, PNG ou WebP de até 5 MB. O apelido, quando preenchido, aparece como seu nome nos comentários. A foto é pública e pode ser removida na mesma tela.

### Ganhar badges e resgatar NFTs

As badges ficam em **Meu perfil**. O menu da conta mostra quantas conquistas novas esperam por você em **Notificações**.

| Badge | Como ganhar |
| --- | --- |
| Apoio que chegou | Ter um apoio liberado para uma campanha na Cardano. |
| Rede de apoios | Ter apoios liberados em três campanhas diferentes, usando carteiras vinculadas à sua conta. |
| Puxou conversa | Publicar o primeiro comentário com a sua conta. |
| Top 3 doações | Uma carteira vinculada à sua conta fica entre as três com mais apoio liberado no mês. |

O ranking considera liberações confirmadas pelo Ajuri dentro do mês em UTC. Cada cofre aceita um depósito fixo de 10 tADA e a soma no ranking abrange todas as campanhas. Em empate, ganha quem chegou ao total primeiro. O resultado aparece após o fim do mês. Reembolsos, valores ilustrativos e lançamentos em reais não entram. Liberações de versões antigas sem data entram na contagem de campanhas, mas ficam fora do ranking mensal.

1. Em **Meu perfil → Carteira**, conecte a carteira que você usa para apoiar campanhas. Cada carteira fica vinculada a uma conta do Ajuri por rede.
2. Volte a **Meu perfil** e selecione **Emitir NFT** na conquista. A badge de uma campanha específica vai para a carteira que fez aquele apoio.
3. Use **Verificar emissão** para consultar a confirmação e **Ver transação** para abrir o explorador da rede.

### Habilitar a emissão no ambiente de teste

1. Configure `CARDANO_NETWORK` e uma chave `BLOCKFROST_PROJECT_ID` da mesma rede.
2. Defina `AJURI_BADGES_ENABLED=1` no `.env` e inicie a API.
3. Abasteça com tADA o endereço público da carteira emissora que aparece no log. O saldo cobre a taxa e o depósito mínimo da saída que contém o NFT.
4. Preserve o SQLite e o arquivo privado `data/<rede>-badge-issuer.json` juntos ao migrar o ambiente.

O resgate valida a conta e a carteira. O Ajuri registra uma emissão por conquista e rede, guarda a transação assinada antes do envio e reaproveita a mesma entrada caso precise reconstruí-la. Cada tipo de badge tem uma arte própria, incluída nos metadados do NFT. Os testes de emissão usam uma transação assinada localmente e um provedor simulado.

Os endpoints estão na [referência HTTP](api.md#comentários-perfil-e-badges).

### Notificação de primeira doação na Biblioteca

Ao doar pela Lace, a preparação indica se a carteira ainda não possui doações confirmadas no histórico da Biblioteca. Depois que a nova transação aparece como confirmada, a página exibe uma badge lateral de “Primeira doação”, com link para o explorador e botão de fechar. O navegador preserva a notificação pendente ao recarregar. É uma conquista visual, independente da emissão de NFT e das badges do cofre.
