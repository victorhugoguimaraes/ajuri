# Demonstração do Ajuri na Cardano

A proposta é mostrar um registro comunitário saindo do Ajuri e ganhando uma prova pública de integridade. A apresentação usa a Preprod, rede Cardano de testes.

Os [slides do Ajuri](../apresentacao/README.md) introduzem o nome, o funcionamento do cofre e a campanha da biblioteca. No último slide, abra o site para mostrar o fluxo ao vivo.

## Antes da apresentação

1. Configure `CARDANO_NETWORK=preprod` e `BLOCKFROST_PROJECT_ID` com uma chave Preprod no `.env`. Use `bun run check:preview` para consultar a rede e montar uma publicação sem enviá-la. O comando usa a rede configurada.
2. Rode `bun run dev` e abra [Publicações](http://localhost:5173/gestao/publicacoes).
3. Entre com o usuário `admin` e a senha de teste `admin`. Clique em **Usar carteira de teste**. Em **Detalhes da carteira**, copie o endereço público. Abasteça-o na Preprod pelo [faucet oficial](https://docs.cardano.org/cardano-testnets/tools/faucet) ou por outra carteira de testes na mesma rede.
4. Confira o saldo antes da apresentação. Separe o suficiente para o UTxO com o script, os 2 tADA do estado da campanha, os 5 tADA reservados para collateral e as taxas.

## Demonstração ao vivo

1. Na gestão, prepare, revise e assine a **publicação do contrato**. Clique em **Verificar confirmação** até aparecer o link **Ver contrato publicado** no histórico.
2. Prepare, revise e assine o **registro inicial da campanha**. Verifique a rede até a confirmação.
3. Confirme uma contribuição pendente na gestão. Prepare, revise e assine a publicação desse evento. Agora a transação consome o estado anterior da campanha, lê a saída do script publicado no passo 1 e cria o estado seguinte. Use **Verificar confirmação** para atualizar o histórico.
4. Abra a [página pública, seção de transparência](http://localhost:5173/campanhas/biblioteca#transparencia). Expanda o evento e abra sua transação no explorador. Mostre que o hash pode ser recalculado a partir dos dados e que a atualização usa a referência do validador.

Para uma apresentação curta, faça os dois primeiros passos antes e publique ao vivo a atualização. Assim, você mostra a reutilização do script com uma única nova transação durante a fala.

## Se a rede demorar

Na página pública, expanda **Abertura da campanha** e clique em **Conferir registro**. O navegador recalcula o SHA-256 e compara com o hash salvo. O status **Salvo no Ajuri** identifica registros que ainda não têm uma publicação confirmada. Essa conferência não grava dados nem envia transações.

## Demonstrar o cofre da biblioteca

1. Ative `AJURI_VAULT_LOCAL_DEMO=1` no `.env` e reinicie a aplicação. Entre na gestão e abra [Gerenciar cofre](http://localhost:5173/gestao/campanha#cofre-gestao).
2. Abra **Usar as carteiras da apresentação** e copie os dois endereços. Envie tADA na Preprod. Cada carteira precisa de uma saída separada de 5 tADA como garantia e de saldo livre para taxas. A carteira do coletivo precisa também dos 10 tADA do depósito e do valor necessário para publicar a referência CIP-33.
3. Em cada etapa, clique no botão da carteira de teste, revise a taxa e escolha **Assinar e enviar**. Aguarde a confirmação antes de seguir para a próxima etapa.
4. Publique as regras, deposite os 10 tADA, aprove primeiro pelo coletivo e depois pela comunidade. Libere o valor e abra o comprovante público na linha do tempo. Até a liberação, as duas aprovações mantêm o saldo inteiro no contrato.
5. Quem acompanha abre a [página pública](http://localhost:5173/campanhas/biblioteca#cofre) e vê as confirmações sem login ou carteira. A página pública oferece depósito e devolução quando cada operação estiver disponível. Se o prazo de sete dias vencer, a carteira que fez o depósito pode preparar a devolução.

O modo local usa duas chaves de teste separadas operadas pela mesma instalação. Para demonstrar com extensões, desative o modo local, configure dois endereços públicos distintos em `AJURI_VAULT_ORGANIZER_ADDRESS` e `AJURI_VAULT_COMMUNITY_ADDRESS`, e conecte a carteira de cada papel no momento indicado. As duas opções usam a mesma rede, o mesmo contrato e o fluxo de revisão e confirmação.
