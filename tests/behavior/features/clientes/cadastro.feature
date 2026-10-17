# language: pt
# Phase 1 "Clientes": RN23, RN24, RN27. Runs against a live API (API_URL).
@clientes
Funcionalidade: Cadastro de clientes
  Como treinador
  Quero cadastrar clientes com a modalidade de atendimento
  Para montar fichas e enviar o link de treino

  Contexto:
    Dado que estou autenticado como treinador

  Cenário: Cadastrar um cliente presencial
    Quando cadastro o cliente "Ana Presencial" na modalidade "PRESENCIAL"
    Então o cliente é criado com a modalidade "PRESENCIAL"
    E o cliente aparece na lista de clientes

  Cenário: Cadastro sem modalidade é recusado
    Quando cadastro o cliente "Sem Modalidade" sem modalidade
    Então a resposta tem o status 400
    E o erro aponta o campo "modality"

  Cenário: Listar clientes por modalidade
    Dado que existe o cliente "Bruno Consultoria" na modalidade "CONSULTORIA"
    E que existe o cliente "Carla Híbrida" na modalidade "HIBRIDO"
    Quando listo os clientes da modalidade "CONSULTORIA"
    Então a lista contém o cliente "Bruno Consultoria"
    E a lista não contém o cliente "Carla Híbrida"

  Cenário: Mudar a modalidade mantém o histórico
    Dado que existe o cliente "Diego Mudança" na modalidade "PRESENCIAL"
    Quando mudo a modalidade do cliente "Diego Mudança" para "HIBRIDO"
    Então o cliente fica na modalidade "HIBRIDO"
    E o histórico de modalidade do cliente "Diego Mudança" tem 2 registros
    E o último registro do histórico vai de "PRESENCIAL" para "HIBRIDO"
