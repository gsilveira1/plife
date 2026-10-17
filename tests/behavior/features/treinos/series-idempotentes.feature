# language: pt
# RN22 e seção 6.3 da arquitetura: as séries só são acrescentadas, e o reenvio não duplica.
@treinos
Funcionalidade: Séries e sessões idempotentes
  Como aluno na academia com internet instável
  Quero reenviar meus registros sem medo
  Para que nenhuma série fique duplicada

  Contexto:
    Dado que estou autenticado como treinador
    E que o aluno tem a modalidade "PRESENCIAL" e uma ficha ativa
    E que o aluno abriu o link do cliente
    E que o aluno iniciou pelo link uma sessão com uma chave de idempotência

  Cenário: A mesma série enviada duas vezes fica gravada uma vez
    Quando o aluno envia uma série do primeiro exercício
    Então a resposta tem o status 200
    Quando o aluno envia a mesma série de novo
    Então a resposta tem o status 200
    E a sessão do aluno tem 1 série(s) gravada(s)

  Cenário: A mesma chave de idempotência repete a resposta
    Quando o aluno inicia de novo a mesma sessão com a mesma chave de idempotência
    Então a resposta tem o status 201
    E a API indica que repetiu a resposta
    E o aluno tem 1 sessão(ões) registrada(s)

  Cenário: A mesma chave com outro conteúdo é recusada
    Quando o aluno usa a mesma chave de idempotência para outra sessão
    Então a resposta tem o status 422
    E o código do erro é "IDEMPOTENCY_KEY_REUSED"
    E o aluno tem 1 sessão(ões) registrada(s)
