# language: pt
# Seção 6.3 da arquitetura: a fila do aparelho envia depois o treino feito sem internet.
@treinos
Funcionalidade: Sincronização do treino feito sem internet
  Como aluno que treina sem sinal
  Quero que meu treino chegue quando a internet voltar
  Para que o histórico e o treino da vez fiquem certos

  Contexto:
    Dado que estou autenticado como treinador
    E que o aluno tem a modalidade "PRESENCIAL" e uma ficha ativa
    E que o aluno abriu o link do cliente

  Cenário: O treino enviado depois aparece no histórico e avança o treino da vez
    Quando o aluno envia depois um treino feito sem internet há 90 minutos
    Então a resposta tem o status 200
    E o histórico do aluno mostra o treino concluído com 2 série(s)
    E o treino da vez do aluno é "Treino B"

  Cenário: O treino iniciado antes do arquivamento da ficha é aceito
    Dado que a ficha do aluno foi arquivada agora
    Quando o aluno envia depois um treino feito sem internet há 90 minutos
    Então a resposta tem o status 200

  Cenário: O treino iniciado depois do arquivamento da ficha é recusado
    Dado que a ficha do aluno foi arquivada agora
    Quando o aluno inicia pelo link uma sessão no modo "SELF_GUIDED"
    Então a resposta tem o status 409
    E o código do erro é "SHEET_NOT_ACTIVE"
