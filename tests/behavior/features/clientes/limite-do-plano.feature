# language: pt
# RN36 and RN37: the FREE plan allows five active clients. The limits live in the platform configuration.
@clientes @plano
Funcionalidade: Limite de clientes ativos do plano
  Como treinador no plano grátis
  Quero saber quando atinjo o limite de clientes ativos
  Para inativar um cliente ou mudar de plano

  Contexto:
    Dado que estou autenticado como treinador
    E que o meu tenant está no plano "FREE"

  Cenário: O sexto cliente ativo é recusado
    Dado que o meu tenant tem 5 clientes ativos
    Quando cadastro o cliente "Sexto Cliente" na modalidade "PRESENCIAL"
    Então a resposta tem o status 409
    E o código do erro é "PLAN_LIMIT_REACHED"
    E o erro informa o limite 5

  Cenário: Inativar um cliente libera a vaga
    Dado que o meu tenant tem 5 clientes ativos
    Quando inativo um dos clientes ativos
    E cadastro o cliente "Novo na Vaga" na modalidade "PRESENCIAL"
    Então o cliente é criado com a modalidade "PRESENCIAL"
    E reativar o cliente inativado é recusado com "PLAN_LIMIT_REACHED"
