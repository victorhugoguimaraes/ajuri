# Ajuri | Roteiro de apresentação

Use as falas como guia. Os tópicos em negrito ajudam a retomar a sequência sem precisar ler palavra por palavra.

## 01 | Ajuri

**Problema.** “Quando eu faço uma doação para um projeto do bairro, como acompanho o que aconteceu com aquele dinheiro?”

**Proposta.** “O Ajuri reúne a campanha, o histórico de apoios e as despesas em um só lugar. Com a Cardano, quem quiser pode abrir a transação e conferir o registro por conta própria.”

## 02 | De onde vem o nome Ajuri?

**Mutirão.** “Ajuri é uma palavra de origem tupi usada no Amazonas para falar de mutirão. Pensa nos vizinhos que se juntam para equipar uma sala de leitura.”

**Conexão com o projeto.** “A campanha reúne as contribuições. No cofre com votação, os doadores também podem participar da decisão sobre uma despesa.”

## 03 | O que fica no site e o que vai para a Cardano?

**No Ajuri.** “Na interface, eu vejo a campanha, a meta e as despesas planejadas. Por trás, React mostra as telas, Bun roda o servidor e SQLite guarda os registros e os documentos.”

**Na Cardano.** “A carteira assina a operação. A Cardano valida a transação e aplica as regras do cofre quando ele é usado. Na apresentação, eu vou usar tADA na Preprod. Os reais servem como referência de valor.”

---

# Carteira, cofre e votação

## 04 | Como funciona a doação pela Lace?

**Da entrada à assinatura.** “Na Biblioteca, eu digito o valor em reais e o Ajuri mostra quanto isso representa em tADA pela cotação de ADA. Ao clicar em Confirmar na Lace, eu confiro o envio e a taxa e autorizo a transação na extensão.”

**Integração.** “O site conversa com a extensão pela CIP-30. Se eu conectar a carteira para recuperar meu histórico, posso receber um pedido de assinatura de uma mensagem. Isso prova que eu controlo o endereço, sem movimentar saldo.”

## 05 | Como o cofre guarda o saldo?

**UTxO.** “Um UTxO é uma saída disponível para gastar. Pensa nele como uma saída que guarda valor e, no caso do cofre, também guarda os dados da campanha.”

**Troca de estado.** “Formamos uma nova saída a cada mudança. A doação aumenta o saldo. O voto muda os dados e mantém o valor. No pagamento, uma saída vai ao fornecedor e a outra mantém o restante no cofre.”

## 06 | Da despesa planejada à votação

**Publicação.** “A campanha pode publicar uma despesa com descrição, valor em reais, carteira do fornecedor e foto opcional. O Ajuri fixa o equivalente em tADA e usa a meta como limite por despesa.”

**Sorteio.** “A votação começa em uma etapa separada, no gerenciamento. O Ajuri usa uma lista fechada de doadores elegíveis e o hash de um bloco futuro. São dois grupos de três a cinco pessoas. O fornecedor fica de fora.”

**Grupos.** “O primeiro inclui o maior doador elegível e doadores com histórico de participação. O segundo é sorteado entre os demais elegíveis. Para pagar, cada grupo precisa aprovar por maioria simples.”

---

# Validação na Cardano

## 07 | O que o contrato Aiken confere?

**Estado e ação.** “Escrevemos o validador em Aiken. O datum é o estado guardado no cofre. O redeemer indica o que a transação está tentando fazer, como votar ou pagar.”

**Regras.** “O Ajuri verifica a elegibilidade para o sorteio. O contrato confere a assinatura e a participação no grupo publicado, impede voto duplicado e, na hora de pagar, exige as duas maiorias. Também confere o valor, o fornecedor e o saldo que fica no cofre.”

## 08 | Como o Ajuri reaproveita o contrato?

**Duas saídas diferentes.** “Uma saída guarda o saldo e o estado do cofre. Em outra, publicamos uma referência com o código do contrato.”

**CIP-33.** “Quando alguém vota ou paga, a transação aponta para a saída de referência. Enquanto ela estiver disponível, podemos usar o código que já está publicado.”

## 09 | O que a blockchain prova?

**Decisão e validação.** “Os doadores decidem se a despesa deve ser paga. A Cardano verifica se o pagamento segue as regras registradas e permite consultar a transferência.”

**Hash e comprovante.** “O hash é como uma impressão digital dos dados. Ele ajuda a conferir se o conteúdo mudou. A comunidade confere a nota fiscal, o que foi comprado e se a entrega aconteceu.”

---

# Abertura e pagamento

## 10 | Quanto custa abrir o cofre?

**Parte fixa.** “A abertura coloca 2 tADA no cofre como reserva inicial. Esse é o valor fixo que o Ajuri usa.”

**Valores desta campanha.** “Na nossa abertura, 24,067040 tADA ficaram em uma saída da carteira responsável que guarda a referência. Já as duas taxas somaram 0,579118 tADA. Ao todo, precisamos de 26,646158 tADA disponíveis.”

**Transição.** “A reserva fica no cofre, o valor da referência fica na própria carteira e as taxas são cobradas pela rede. O mínimo da referência e as taxas podem variar. Agora vamos supor que o cofre já tenha recebido doações.”

## 11 | Um pagamento de cada vez

**Cenário.** “Imagina que o cofre tem 20 tADA e os dois grupos aprovaram uma despesa de 6 tADA. A transação consome a saída de 20, paga 6 ao fornecedor e cria outra saída com 14 para o cofre.”

**Taxa e saldo.** “A carteira que assina paga a taxa separadamente. O saldo restante continua sujeito às regras do contrato e pode apoiar outras despesas aprovadas.”

## 12 | Depois que o fornecedor recebe

**Conferência.** “No Ajuri, eu abro a transação para conferir o valor e o destino do pagamento. Depois do pagamento, a campanha pode anexar a nota fiscal ou outro comprovante.”

**Pendência.** “Quem acompanha a campanha vê se o documento foi anexado ou se ainda está pendente.”

---

# Biblioteca e demonstração

## 13 | Dois caminhos para doar à Biblioteca

**Lace e envio manual.** “No primeiro caminho, eu informo o valor em reais e assino pela Lace. No segundo, copio o endereço da Biblioteca e faço o envio pela minha carteira. O Ajuri acompanha a confirmação nos dois casos.”

**Histórico.** “O envio manual aparece como Doador anônimo na lista pública. A transação continua visível no explorador. Em Minhas doações, posso conectar a Lace para consultar os envios da minha carteira.”

## 14 | Demonstração

**Antes de apresentar.** Deixe a Lace na Preprod com tADA, o site aberto e uma transação confirmada à mão. Se faltar saldo, use o faucet oficial da Cardano antes de começar.

1. **Entrar e abrir a Biblioteca.** “Vou entrar no Ajuri, abrir o catálogo e escolher a Biblioteca do Jardim Aurora.”
2. **Doar com a Lace.** Digite um valor pequeno em reais. “O site converte para tADA. Na Lace, eu confiro o destino e a taxa antes de assinar.” Mostre também o ícone que copia o endereço para envio manual.
3. **Conferir o recebimento.** Abra Doações já feitas e siga o link da transação confirmada. “Assim que a Cardano confirmar, o Ajuri atualiza o histórico.” Se o envio ao vivo ainda estiver pendente, mostre a confirmação anterior enquanto aguarda.
4. **Abrir o gerenciamento.** Vá a Minhas campanhas, abra Gerenciar cofre e mostre o saldo, as publicações e uma despesa planejada. A transação de abertura também mostra o endereço do contrato no explorador.
5. **Mostrar o sorteio.** “A despesa já é pública. Quando houver doadores elegíveis para os dois grupos, a gestão pode iniciar o sorteio e publicar a votação.” Se os grupos ainda estiverem incompletos, mostre o botão e explique a próxima etapa.
