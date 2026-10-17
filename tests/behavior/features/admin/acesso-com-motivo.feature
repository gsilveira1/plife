# language: pt
# RN05: admins only reach the data of a tenant through the console, with a recorded reason and an
# audit row for the access and for every request. The admin logs in with MFA (dev seed admin).
@admin @rn05
Funcionalidade: Acesso de suporte com motivo
  Como admin da plataforma
  Quero acessar um tenant somente com um motivo registrado
  Para que todo acesso de suporte fique auditado

  Contexto:
    Dado que estou autenticado como admin da plataforma com MFA
    E existe um tenant de treinador

  Cenário: Acesso com motivo gera auditoria e um token de 30 minutos
    Quando o admin pede acesso ao tenant com o motivo "Chamado 42: cliente não abre o link"
    Então a resposta tem o status 201
    E o acesso expira em 30 minutos
    E a auditoria do tenant tem a ação "admin.tenant.access" com o motivo "Chamado 42: cliente não abre o link"
    Quando o admin usa o token de acesso para chamar GET "/v1/auth/me"
    Então a resposta tem o status 200
    E a sessão descreve o tenant acessado
    E a auditoria do tenant tem a ação "admin.tenant.request" com o motivo "GET /v1/auth/me"

  Cenário: Um motivo curto é recusado
    Quando o admin pede acesso ao tenant com o motivo "curto"
    Então a resposta tem o status 400

  Cenário: O token de acesso não abre o console
    Quando o admin pede acesso ao tenant com o motivo "Chamado 43: conferir o plano do tenant"
    Então a resposta tem o status 201
    Quando o admin usa o token de acesso para chamar GET "/v1/admin/tenants"
    Então a resposta tem o status 403

  Cenário: Um treinador não acessa o console
    Dado que estou autenticado como treinador
    Quando eu chamo GET "/v1/admin/tenants"
    Então a resposta tem o status 403
