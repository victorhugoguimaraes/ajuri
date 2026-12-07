# Referência HTTP local

O navegador usa `/api` na mesma origem do frontend. O Vite encaminha as chamadas para a API Bun em `127.0.0.1:3001`. Respostas usam JSON e `Cache-Control: no-store`. A API não habilita CORS genérico.

## Leitura pública

- `GET /api/ada-quote` retorna `brlPerAda` (reais por ADA) e `retrievedAt` (instante da consulta em UTC). A API reutiliza a cotação por 60 segundos. Se a fonte estiver indisponível, responde HTTP 503 e aguarda 15 segundos antes de tentar novamente. A estimativa se refere à ADA da rede principal.
- `GET /api/health`: estado da API, rede de testes ativa e indicador de configuração do provedor; não expõe a chave.
- `GET /api/state`: campanha, contribuições, propostas, despesas, eventos, apoios do administrador, sessão atual e estado da fila Cardano.
- `GET /api/audit`: lista de eventos públicos com hashes e referências on-chain quando confirmados.

A sessão em `/state` informa `authenticated`, `walletAddress`, `signingMode` e disponibilidade da carteira local. O snapshot não contém seed, chave Blockfrost, senha ou CBOR privado de uma transação em revisão.

## Login e sessão

`POST /api/login` recebe `{"username":"admin","password":"senha-local"}` e grava o cookie `ajuri_admin_session` HttpOnly, SameSite=Strict, restrito a `/api`, com validade de oito horas. Há limitação de tentativas de login. `POST /api/logout` revoga a sessão e remove o cookie.

Toda chamada POST precisa enviar `Origin` igual a `APP_ORIGIN` (por padrão `http://localhost:5173`). Os demais endpoints de escrita exigem sessão autenticada. Exemplos CLI devem guardar o cookie fora do repositório e não publicar credenciais em logs.

## Registros financeiros e decisões

`POST /api/records` recebe um objeto com `kind` e os campos da operação:

- `contribution`: `label` e `amount`. Cria uma contribuição pendente.
- `confirm`: `id` de uma contribuição pendente. Marca o recebimento como conferido.
- `expense`: `description` e `amount`. Salva uma despesa publicada.
- `proposal`: `title`, `description` e `amount`. Abre uma proposta com orçamento.
- `vote`: `id` da proposta aberta. Registra um apoio favorável do administrador; um apoio por proposta.
- `close-proposal`: `id` da proposta aberta. Registra o resultado segundo o quórum descrito na interface.

Exemplo de contribuição, sem credenciais:

```json
{"kind":"contribution","label":"Contribuição anônima","amount":25.50}
```

Valores são números em reais, positivos, com até duas casas decimais. A implementação converte para centavos antes de persistir. `label` é identificação pública: não coloque dados privados nesse campo. O sucesso retorna HTTP 201 com `{"ok":true}`; o frontend atualiza o snapshot em seguida.

## Autenticação da extensão

1. `POST /api/wallet/challenge`: recebe `address` (hex CIP-30 ou bech32 testnet) e retorna `message` e `address` normalizado.
2. A extensão assina o texto com CIP-8; o bridge do frontend converte o texto para UTF-8 hexadecimal conforme a interface CIP-30.
3. `POST /api/wallet/verify`: recebe `{"signature":{"key":"...","signature":"..."}}`. Verifica o desafio, vincula a carteira à sessão e invalida o desafio.

O desafio dura cinco minutos e não pode ser reutilizado. Esse fluxo comprova controle da carteira, não recebimento de pagamento.

## Carteira local de testes

`POST /api/wallet/local` ativa a carteira dedicada à rede de testes e retorna endereço, saldo em tADA, rede e modo de assinatura. A seed é criada/lida somente no backend e nunca retorna por HTTP. Essa opção é custodiada no computador da apresentação, não um serviço de carteira adequado a hospedagem pública.

## Preparar, revisar, assinar e reconciliar

- `POST /api/blockchain/prepare`: para extensão autenticada; recebe `utxos` e `collateral` como listas de CBOR CIP-30. A API resolve as referências no provedor e prepara a publicação do validador ou o próximo evento.
- `POST /api/blockchain/prepare-local`: para sessão vinculada à carteira local; lê seus UTxOs no backend e prepara a publicação do validador ou o próximo evento.
- Ambos retornam um job com `id`, `sequence`, `eventHash`, `txHash`, `expiresAt`, `unsignedTx` e `feeLovelace` para revisão. O campo `kind` distingue a publicação do validador (`reference`) dos registros da campanha (`event`). O primeiro evento cria o estado; as atualizações consomem o UTxO canônico e leem o script de referência.
- `POST /api/blockchain/submit`: recebe `id` e `witnesses` CIP-30. A API combina as assinaturas com a transação preparada e exige o mesmo hash de corpo antes de enviar.
- `POST /api/blockchain/sign-local`: recebe `id` e assina a transação preparada com a seed local, após a revisão na interface.
- `POST /api/blockchain/retry`: recebe `id` e reenvia o mesmo corpo assinado persistido. Não cria outro registro.
- `POST /api/blockchain/sync`: consulta a rede configurada, confere o script publicado ou valida a saída e o datum do evento.

Os estados são `prepared`, `submitted`, `confirmed` e `expired`. Preparar não transmite e transmitir não confirma. A validade é de dez minutos. A liberação por expiração requer ausência na rede após a validade mais um minuto. Erro de provedor não é tratado como ausência.

## Erros

O corpo de erro tem o formato `{"error":"mensagem"}`. Estados principais: 400 para entrada inválida, 401 para sessão ausente ou inválida, 403 para origem/carteira não autorizada, 404 para registro/rota ausente, 409 para conflito de estado, 429 para limitação de login, 502 para falha de comunicação de envio/rede e 503 para provedor não configurado. Erros inesperados retornam uma mensagem genérica HTTP 500; confira a API local para diagnóstico.

O cofre usa uma sessão de carteira independente da sessão da gestão. `POST /api/vault/wallet/challenge` recebe o endereço de pagamento e devolve uma mensagem de uso único. `POST /api/vault/wallet/verify` valida a assinatura CIP-8 e abre a sessão do cofre. `POST /api/vault/wallet/logout` encerra essa sessão. Os endpoints públicos de preparação e envio aceitam depósito e devolução com a carteira dessa sessão. Publicação, aprovação e liberação usam `POST /api/vault/manage/prepare` e `POST /api/vault/manage/submit` com as sessões da gestão e da carteira responsável. A consulta `GET /api/vault` continua pública.

### Cofre de despesas das campanhas novas

- `POST /api/expense-vault/campaigns/:id/configure` associa a carteira conectada à campanha da conta. `GET /api/expense-vault/campaigns/:id` mostra saldo em lovelace, datum, transações confirmadas, pendência e carteira conectada.
- `POST /api/expense-vault/campaigns/:id/prepare` recebe ação, UTxOs e collateral da extensão; devolve transação sem assinatura. `POST .../submit` recebe `id` e testemunhas CIP-30. Reenvio da mesma pendência usa só o `id`. Ações: `reference`, `open`, `deposit`, `propose`, `vote`, `replace`, `pay`, `reject`, `close`, `claim`.
- `POST /api/expense-vault/campaigns/:id/join` inscreve no sorteio a carteira autenticada com doação confirmada. `GET .../expenses` lista as despesas e os dados auditáveis do sorteio. `POST .../expenses` publica a despesa planejada e recebe multipart com `description`, `amountBrl` em reais e `supplier`. O valor deve ser de até a meta da campanha. O Ajuri guarda os centavos em `amountCents` e converte o valor pela cotação ADA/BRL, fixando `amountLovelace` para o contrato. `POST .../draw` recebe `expenseId`, registra a lista de doadores elegíveis sem o fornecedor e fixa a altura do próximo bloco. `POST .../receipt` recebe `expenseId` e `receipt` após pagamento confirmado.
- `POST .../expenses` também aceita `photo` como arquivo opcional em JPEG ou PNG, exibido em `GET /api/expense-vault/expenses/:id/photo`.
- `GET /api/expense-vault/expenses/:id/receipt` exibe o comprovante. A rota `/budget` exibe anexos antigos. PDF, PNG e JPEG são validados pelo conteúdo e limitados a 5 MB.

### Contas e carteiras

POST /api/account/password recebe currentPassword e password, exige uma conta comum autenticada, troca o hash da senha e revoga as sessões anteriores. A resposta renova o cookie da sessão atual e limpa os cookies de carteira. Consulte [o fluxo de autenticação](arquitetura.md#contas-carteiras-e-conquistas) para escopo dos cookies e compatibilidade de carteiras.

## Foto de capa da campanha

POST /api/campaigns também aceita multipart/form-data, com os mesmos campos do formulário e photo opcional (JPG, PNG ou WebP, até 5 MiB). O servidor decodifica a imagem, aplica orientação EXIF, limita resolução e reencoda para WebP sem metadados. SVG e arquivos inválidos são recusados. O limite HTTP é 6 MiB para acomodar a foto e os campos. JSON sem foto continua compatível.

A foto é armazenada no SQLite, em created_campaigns.photo (migração aditiva). As respostas incluem image quando há uma foto: /api/campaigns/:id/photo. GET desse endereço entrega image/webp com nosniff e cache privado; rascunhos só podem ser vistos pela conta dona, campanhas ativas têm foto pública. Repetir a mesma criação com os mesmos dados e foto continua idempotente; trocar a foto usando o mesmo identificador resulta em 409.

## Comentários, perfil e badges

- `GET /api/campaigns/:id/comments` lista comentários de campanhas publicadas e da campanha de exemplo. Aceita o cursor `before`. `POST` exige conta e recebe `body` de até 1000 caracteres.
- `POST /api/profile` aceita nome e apelido. Para enviar foto, use multipart com o campo `avatar`. Envie `removeAvatar=yes` para remover a foto. A foto de perfil é pública e exibida no perfil e nos comentários.
- O cofre anterior da biblioteca aceita um depósito por etapa. A conquista de apoio reconhece a carteira desse depósito após a liberação confirmada. O cofre novo de despesas aceita vários doadores; esse badge ainda não é emitido para ele.
- `GET /api/badges` lista as conquistas da conta. `POST /api/badges/:id/claim` emite o NFT para a carteira vinculada na rede de teste e reconcilia envios repetidos.
- `GET /api/badge-notifications` lista as notificações de conquista da conta. `POST /api/badge-notifications/read` marca como lidos os identificadores enviados em `{ "ids": [...] }`.
- Para habilitar a emissão, defina `AJURI_BADGES_ENABLED=1` e configure a Blockfrost da rede de teste. Ao iniciar, a API gera uma carteira emissora dedicada e mostra seu endereço público no log. Abasteça esse endereço com tADA da mesma rede para cobrir a taxa e o depósito mínimo do NFT. O resgate fica em Meu perfil.

## Doações diretas à Biblioteca

- `GET /api/library-donations` retorna endereço de recebimento, rede, lista recente, `count`, `totalLovelace`, histórico da carteira autenticada e `syncError`. `count` conta transações confirmadas, não pessoas únicas. O frontend apresenta separadamente a quantidade de apoios demonstrativos.
- `POST /api/library-donations/prepare` recebe endereço, UTxOs, valor em reais e cotação; retorna uma transação sem assinatura, seu valor em lovelace, a taxa e `isFirstDonation`, calculado pelo histórico confirmado conhecido da carteira na Biblioteca.
- `POST /api/library-donations/submit` recebe o identificador e as assinaturas CIP-30. O histórico é atualizado após conferência na rede. O envio manual para o mesmo endereço também é acompanhado.

Os gastos preparados para a apresentação não geram transações e não alteram o total confirmado retornado por esses endpoints.
