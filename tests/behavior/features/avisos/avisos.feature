# language: pt
# Plano de avisos, passo 2: a contagem, as abas da lista, marcar um aviso como lido e marcar todos.
# Os avisos de teste entram direto no banco (BDD_DATABASE_URL): nenhum fluxo do passo 2 cria um aviso.
@avisos
Funcionalidade: Avisos do treinador
  Como dono do tenant
  Quero ver e marcar os meus avisos
  Para saber o que precisa da minha atenção

  Contexto:
    Dado que estou autenticado como treinador
    E que não tenho avisos
    E que tenho um aviso "QUOTA_80" com a chave "band:80:2026-12" não lido
    E que tenho um aviso "MEDICAL_CLEARANCE" com a chave "anamnesis:bdd" não lido
    E que tenho um aviso "QUOTA_100" com a chave "band:100:2026-11" resolvido

  Cenário: A contagem tem só os avisos não lidos e não resolvidos
    Quando eu consulto a contagem de avisos
    Então a resposta tem o status 200
    E a contagem de avisos não lidos é 2

  Cenário: A aba "não lidos" exclui os resolvidos e a aba "todos" mostra todos
    Quando eu listo os avisos da aba "unread"
    Então a resposta tem o status 200
    E a lista de avisos tem "MEDICAL_CLEARANCE, QUOTA_80", nesta ordem
    E o aviso "MEDICAL_CLEARANCE" da lista é urgente
    E o aviso "QUOTA_80" da lista não é urgente
    Quando eu listo os avisos da aba "all"
    Então a resposta tem o status 200
    E a lista de avisos tem "QUOTA_100, MEDICAL_CLEARANCE, QUOTA_80", nesta ordem

  Cenário: Marcar um aviso como lido
    Quando eu marco como lido o aviso "QUOTA_80"
    Então a resposta tem o status 204
    E a contagem de avisos não lidos é 1
    Quando eu listo os avisos da aba "unread"
    Então a lista de avisos tem "MEDICAL_CLEARANCE", nesta ordem

  Cenário: Marcar todos os avisos como lidos
    Quando eu marco todos os avisos como lidos
    Então a resposta tem o status 204
    E a contagem de avisos não lidos é 0
    Quando eu listo os avisos da aba "all"
    Então a lista de avisos tem "QUOTA_100, MEDICAL_CLEARANCE, QUOTA_80", nesta ordem

  Cenário: Um aviso que não é meu não existe para mim
    Quando eu marco como lido um aviso que não existe
    Então a resposta tem o status 404
    E o código do erro é "NOT_FOUND"
