# Ajuri em Cardano

## Papel da blockchain

Cardano registra **provas de integridade** dos eventos públicos da campanha. Pix e outros pagamentos em reais ocorrem fora da plataforma. A verificação do recebimento é manual. Os cofres e as doações Cardano usam exclusivamente tADA da rede de testes. Dados pessoais, comprovantes e registros completos ficam fora da cadeia.

Cada campanha possui um UTxO no validator `campaign_registry` com o hash da chave do responsável, identificador público da campanha, número sequencial e SHA-256 do último evento revisado. Para publicar outro evento, a transação deve consumir esse UTxO e criar exatamente um novo UTxO no mesmo endereço, com o mesmo valor, mesma pessoa responsável, mesma campanha e sequência incrementada em um. A assinatura do responsável é obrigatória.

O hash atesta que o responsável publicou aquele digest em uma transação Cardano. **Não comprova que um Pix foi recebido, que uma despesa ocorreu ou que um documento é verdadeiro.** Essas verificações continuam sendo responsabilidade do sistema e das pessoas autorizadas.

## Contratos e código

Os contratos usam **Aiken 1.1.24** e **Plutus V3**. O arquivo `plutus.json` já compilado permite rodar o site sem instalar Aiken.

- `contracts/validators/vault.ak`: cofre anterior da Biblioteca, com depósito de 10 tADA e duas aprovações.
- `contracts/validators/expense_vault.ak`: cofres das campanhas novas, com doações variáveis, votação por despesa, pagamentos parciais e devoluções.

- `contracts/validators/ajuri.ak`: regras on-chain e testes.
- `contracts/plutus.json`: blueprint CIP-57 gerado por `aiken build`; fonte do script usado no TypeScript.
- `src/cardano/anchor.ts`: endereço do script, hash canônico de evento público e construção de transações não assinadas com Mesh.
- `src/cardano/config.ts`: tipos de rede. O backend usa `CARDANO_NETWORK` e uma chave Blockfrost correspondente.

O evento público inclui apenas `campaignId`, sequência, tipo e `recordHash` (SHA-256 do registro revisado fora da cadeia). `hashPublicEvent` aplica SHA-256 com separação de domínio `ajuri:audit:v1`. Mudanças na serialização exigem uma nova versão do protocolo.

## Desenvolvimento

```bash
cd contracts
aiken fmt --check
aiken check -D
aiken build
```

Para construir transações numa rede de testes, o aplicativo precisa de uma carteira CIP-30 com tADA e collateral, e de um provedor de dados Cardano, a Blockfrost, integrada no backend. `buildCreateAnchor` e `buildAppendAnchor` retornam CBOR não assinado. A interface deve mostrar os detalhes ao responsável antes de pedir assinatura; nesse fluxo, a chave privada permanece na extensão.

## Integração implementada

A API Bun/SQLite mantém eventos canônicos encadeados e uma fila sequencial de publicação. A chave Blockfrost permanece no backend. A assinatura pode ocorrer em extensão CIP-30 autenticada por CIP-8 ou em carteira local dedicada à rede de testes, cuja seed fica em `data/<rede>-wallet.json` (permissão 600, fora do Git).

O fluxo prepara CBOR com validade limitada, exige revisão antes da assinatura, persiste a intenção de envio e consulta a rede para validar o datum antes de confirmar. O UTxO canônico é salvo no banco. Reenvios mantêm o mesmo hash; expiração exige ausência confirmada pela rede de testes antes de nova preparação.

Consulte o [README](../README.md) para instalação e configuração da Preprod.

## Limites antes de um piloto

- Não há token de unicidade global; a API mantém a associação canônica dos registros de campanha.
- Inclusão em bloco é consultada; reorganizações profundas ainda exigem recuperação manual.
- Há uma administração local para a Biblioteca e contas cadastradas para campanhas próprias.
- A âncora de auditoria preserva seus 2 tADA em cada atualização; o cofre de despesas tem regras próprias de devolução.
- É necessária revisão independente antes de considerar mainnet; a API atual aceita Preview e Preprod.


## Fluxo CIP-33

1. `buildPublishReference` coloca o script Aiken em uma saída separada da carteira responsável. Após inclusão em bloco, o backend verifica o hash do script e salva o par transação/índice e o endereço.
2. `buildCreateAnchor` cria a saída inicial de estado. Essa operação cria a saída do contrato e, portanto, ainda não executa o validador de gasto.
3. `buildAppendAnchor` consome o estado anterior, aponta para a saída CIP-33 com `spendingTxInReference` e cria o estado seguinte. O Ajuri exclui saídas com scripts de referência da seleção de fundos e collateral.
4. Se a saída de referência for gasta pela carteira fora do Ajuri, o próximo preparo pede nova publicação. O estado da campanha permanece no UTxO canônico anterior.

O banco registra a rede a partir do primeiro preparo. Use outro `DATABASE_PATH` para mudar de rede quando o banco já tiver transações ou histórico associados.

## Cofre anterior da biblioteca na Preprod

O cofre é um fluxo separado da âncora de auditoria. O validador em [vault.ak](../contracts/validators/vault.ak) recebe duas chaves de pagamento distintas. O protótipo acompanha um depósito de 10 tADA para a etapa **Comprar estantes**. Duas transações registram as aprovações em ordem mantendo o valor na saída do contrato. A transação seguinte libera o valor integral para a chave do coletivo. Uma devolução após o prazo exige a chave de quem depositou e destina o valor à mesma chave.

O gasto usa a referência CIP-33 publicada pelo coletivo. Se a saída de referência for gasta fora do Ajuri, a construção inclui o script diretamente para manter a recuperação possível. A interface mostra os comprovantes após consultar a inclusão em bloco e conferir as saídas da transação. O saldo público acompanha a saída de depósito criada pelo fluxo do Ajuri para esta demonstração.

Para usar o cofre anterior localmente, configure `AJURI_VAULT_LOCAL_DEMO=1` e a chave Blockfrost no `.env`, abasteça as duas carteiras com tADA e abra `/gestao/campanha`. Cada carteira precisa de saldo para taxas e collateral. Para usar extensões, mantenha o modo local desativado e configure os dois endereços públicos do cofre conforme o README.

### Cofre de despesas das novas campanhas

1. Em **Criar campanha**, salve o rascunho com uma conta Ajuri.
2. Conecte a carteira responsável, publique a referência CIP-33 e abra o UTxO inicial do cofre. Cada contrato aplica o identificador da campanha e a chave da pessoa responsável ao validador [expense_vault.ak](../contracts/validators/expense_vault.ak).
3. Após a confirmação da abertura, a campanha aparece no catálogo. Várias carteiras podem depositar valores variáveis de tADA. A primeira doação de cada carteira precisa ser de pelo menos 2 tADA, reservados para eventual devolução; o cofre conserva mais 2 tADA como reserva do estado.
4. A pessoa responsável anexa orçamento ou cobrança, valor e carteira do fornecedor. O Ajuri congela os participantes elegíveis, usa o hash do bloco seguinte para sortear dois grupos distintos de três a cinco pessoas e publica lista, bloco e resultado para auditoria. O primeiro inclui o maior doador e outros doadores engajados; o segundo vem das contas ativas na campanha.
5. Cada pessoa selecionada vota com sua carteira. O validador confere assinatura, participação única e maioria simples em cada grupo. Ausentes podem ser substituídos após o prazo, sem alterar votos dados. A transação de pagamento só libera o valor daquela despesa à carteira do fornecedor e preserva o saldo restante no cofre.
6. O pagamento confirmado fica público com hash de transação. O comprovante final é anexado depois; a ausência fica sinalizada e não impede propor outra despesa. Ao encerrar a campanha, cada doador pode reivindicar a parcela proporcional do saldo não gasto.

O orçamento e o comprovante ficam no SQLite. O datum da proposta registra o SHA-256 do orçamento, mas o contrato não avalia a veracidade do documento nem o critério de elegibilidade aplicado pelo Ajuri. O rascunho fica privado até a confirmação. O processamento de uma ativação já enviada continua no servidor, inclusive se o navegador for fechado.
