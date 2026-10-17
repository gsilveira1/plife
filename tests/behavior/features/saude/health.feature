# language: pt
@saude
Funcionalidade: Saúde da API
  Para saber se a API está no ar
  Como operador da plataforma
  Quero consultar o endpoint de liveness

  Cenário: A API responde ao liveness
    Quando eu chamo GET "/health/live" sem autenticação
    Então a resposta tem o status 200
