# language: pt
# RN29: a flag off blocks the write. RN30: the history of the trainer stays. RN35: the client sees only the types with the flag on.
@avaliacoes
Funcionalidade: Direito à avaliação desligado
  Como treinador
  Quero ligar e desligar o direito a cada avaliação por cliente
  Para controlar o que registro e o que o cliente vê (RN29, RN30, RN35)

  Contexto:
    Dado que estou autenticado como treinador

  Cenário: A flag desligada impede o registro (RN29)
    Dado que existe um cliente "Carla Sem Direito" do sexo "FEMALE" com o direito a dobras desligado
    Quando o treinador registra uma avaliação de dobras com 34 anos, 52 kg e as dobras 5, 7, 3, 5, 10, 3 e 11
    Então a resposta tem o status 403
    E o código do erro é "ENTITLEMENT_DISABLED"

  Cenário: Desligar a flag mantém o histórico do treinador (RN30)
    Dado que existe um cliente "Dora Historico" do sexo "FEMALE" com o direito a dobras ligado
    E o treinador registrou uma avaliação de dobras para o cliente
    Quando o treinador desliga o direito a dobras do cliente
    Então a lista de avaliações do cliente tem 1 item

  Cenário: O cliente vê só os tipos com a flag ligada (RN35)
    Dado que existe um cliente "Eva Link" do sexo "FEMALE" com o direito a dobras ligado
    E o treinador registrou uma avaliação de dobras para o cliente
    E o cliente tem o PIN "123456" e um link de cliente
    Quando o cliente abre o link com o PIN "123456" e aceita o termo
    Então o cliente vê 1 avaliação na aba de avaliações
    Quando o treinador desliga o direito a dobras do cliente
    Então o cliente vê 0 avaliações na aba de avaliações
