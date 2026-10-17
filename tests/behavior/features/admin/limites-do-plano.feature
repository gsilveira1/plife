# language: pt
# RN37: the plan limits live in the platform configuration, editable by the admin without a deploy.
# The second scenario needs the clients module (feature/clients): the orchestrator removes the
# @needs-clients and @wip tags after the merge.
@admin @rn37
Funcionalidade: Limites do plano na configuração da plataforma
  Como admin da plataforma
  Quero alterar os limites de clientes ativos de cada plano
  Para ajustar os planos sem um novo deploy

  Contexto:
    Dado que estou autenticado como admin da plataforma com MFA

  Cenário: O admin altera o limite do plano FREE e a leitura reflete o valor
    Quando o admin define o limite do plano "FREE" como 2
    Então a resposta tem o status 200
    E a configuração da plataforma mostra o limite "FREE" igual a 2
    E a auditoria da plataforma tem a ação "admin.config.change"

  @needs-clients @wip
  Cenário: O treinador atinge o novo limite ao ativar clientes
    Dado que o limite do plano "FREE" é 1
    E existe um tenant de treinador no plano "FREE"
    Quando o treinador cria 2 clientes ativos
    Então a última resposta tem o status 403 com o código "PLAN_LIMIT_REACHED"
