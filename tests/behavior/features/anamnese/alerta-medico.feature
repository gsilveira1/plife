# language: pt
# RN38: qualquer "sim" no PAR-Q+ marca a anamnese e o cliente com o alerta de liberação médica.
@anamnese @rn38
Funcionalidade: Alerta de liberação médica
  Como treinador
  Quero ver um alerta quando o cliente responde "sim" no PAR-Q+
  Para decidir sobre a liberação médica antes de prescrever

  Contexto:
    Dado que estou autenticado como treinador
    E que existe o cliente "Bruno" com PIN "123456" e modalidade "CONSULTORIA"
    E que o treinador solicitou a anamnese de "Bruno"
    E que o cliente abriu o link com o PIN "123456" e aceitou o consentimento

  Cenário: Um "sim" no PAR-Q+ gera o alerta
    Quando o cliente responde "sim" à pergunta "parq.heart" e envia a anamnese
    Então a resposta tem o status 200
    E a anamnese fica com alerta de liberação médica
    E o cliente "Bruno" fica com alerta de liberação médica

  Cenário: Sem "sim" no PAR-Q+ não há alerta
    Quando o cliente envia as respostas da anamnese
    Então a resposta tem o status 200
    E a anamnese fica sem alerta de liberação médica
    E o cliente "Bruno" fica sem alerta de liberação médica
