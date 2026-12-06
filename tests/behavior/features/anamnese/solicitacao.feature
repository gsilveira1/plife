# language: pt
# RN13, RN19, RN20 e seção 9 da arquitetura: pedido de anamnese, envio único e auditoria da leitura.
# Os passos criam o cliente direto no banco (BDD_DATABASE_URL), porque o cadastro de clientes é de outra fatia.
# Plano de avisos, passo 4: o envio, a leitura, o vencimento e um novo pedido mudam os avisos do treinador.
@anamnese
Funcionalidade: Solicitação de anamnese
  Como treinador
  Quero pedir a anamnese do cliente por um link mágico
  Para receber as respostas uma única vez e lê-las com auditoria

  Contexto:
    Dado que estou autenticado como treinador
    E que não tenho avisos
    E que existe o cliente "Ana" com PIN "123456" e modalidade "PRESENCIAL"

  Cenário: Solicitar a anamnese cria um pedido pendente e um link
    Quando o treinador solicita a anamnese de "Ana"
    Então a resposta tem o status 201
    E a resposta contém um pedido de anamnese pendente
    E a resposta contém um link de anamnese válido por 7 dias

  Cenário: O cliente responde uma única vez
    Dado que o treinador solicitou a anamnese de "Ana"
    E que o cliente abriu o link com o PIN "123456" e aceitou o consentimento
    Quando o cliente envia as respostas da anamnese
    Então a resposta tem o status 200
    E a anamnese fica com o status "SUBMITTED"
    E o treinador tem 1 aviso não lido do tipo "ANAMNESIS_SUBMITTED" desta anamnese
    Quando o cliente envia as respostas da anamnese novamente
    Então a resposta tem o status 409
    E o código do erro é "ANAMNESIS_ALREADY_SUBMITTED"
    E a contagem de avisos não lidos é 1

  Cenário: O treinador lê as respostas e a leitura fica auditada
    Dado que o treinador solicitou a anamnese de "Ana"
    E que o cliente abriu o link com o PIN "123456" e aceitou o consentimento
    E que o cliente enviou as respostas da anamnese
    E a contagem de avisos não lidos é 1
    Quando o treinador lê a anamnese de "Ana"
    Então a resposta tem o status 200
    E a resposta contém as respostas descriptografadas
    E existe um registro de auditoria "anamnesis.read" para essa anamnese
    E a contagem de avisos não lidos é 0

  Cenário: Um novo pedido expira o pedido pendente anterior
    Dado que o treinador solicitou a anamnese de "Ana"
    Quando o treinador solicita a anamnese de "Ana"
    Então a resposta tem o status 201
    E o pedido anterior fica com o status "EXPIRED"
    E o treinador tem 0 avisos não lidos do tipo "ANAMNESIS_EXPIRED" do pedido anterior

  Cenário: O vencimento do pedido gera um aviso e um novo pedido o resolve
    Dado que o treinador solicitou a anamnese de "Ana"
    E que o pedido de anamnese passou do prazo de 7 dias
    Quando o treinador lista as anamneses de "Ana"
    Então a resposta tem o status 200
    E a anamnese fica com o status "EXPIRED"
    E o treinador tem 1 aviso não lido do tipo "ANAMNESIS_EXPIRED" desta anamnese
    Quando o treinador solicita a anamnese de "Ana"
    Então a resposta tem o status 201
    E o treinador tem 0 avisos não lidos do tipo "ANAMNESIS_EXPIRED" do pedido anterior
    E a contagem de avisos não lidos é 0
