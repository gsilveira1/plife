# language: pt
# RN38: qualquer "sim" no PAR-Q+ marca a anamnese e o cliente com o alerta de liberação médica.
# Plano de avisos, passo 4: o envio gera o aviso urgente MEDICAL_CLEARANCE no lugar de ANAMNESIS_SUBMITTED.
@anamnese @rn38
Funcionalidade: Alerta de liberação médica
  Como treinador
  Quero ver um alerta quando o cliente responde "sim" no PAR-Q+
  Para decidir sobre a liberação médica antes de prescrever

  Contexto:
    Dado que estou autenticado como treinador
    E que não tenho avisos
    E que existe o cliente "Bruno" com PIN "123456" e modalidade "CONSULTORIA"
    E que o treinador solicitou a anamnese de "Bruno"
    E que o cliente abriu o link com o PIN "123456" e aceitou o consentimento

  Cenário: Um "sim" no PAR-Q+ gera o alerta
    Quando o cliente responde "sim" à pergunta "parq.heart" e envia a anamnese
    Então a resposta tem o status 200
    E o treinador tem 1 aviso não lido do tipo "MEDICAL_CLEARANCE" desta anamnese
    E o treinador tem 0 avisos não lidos do tipo "ANAMNESIS_SUBMITTED" desta anamnese
    E a anamnese fica com alerta de liberação médica
    E o cliente "Bruno" fica com alerta de liberação médica

  Cenário: Sem "sim" no PAR-Q+ não há alerta
    Quando o cliente envia as respostas da anamnese
    Então a resposta tem o status 200
    E o treinador tem 1 aviso não lido do tipo "ANAMNESIS_SUBMITTED" desta anamnese
    E o treinador tem 0 avisos não lidos do tipo "MEDICAL_CLEARANCE" desta anamnese
    E a anamnese fica sem alerta de liberação médica
    E o cliente "Bruno" fica sem alerta de liberação médica

  Cenário: Abrir a anamnese resolve o aviso de liberação médica
    Dado o cliente responde "sim" à pergunta "parq.heart" e envia a anamnese
    E a contagem de avisos não lidos é 1
    Quando o treinador lê a anamnese de "Bruno"
    Então a resposta tem o status 200
    E a contagem de avisos não lidos é 0
    E o treinador tem 0 avisos não lidos do tipo "MEDICAL_CLEARANCE" desta anamnese
