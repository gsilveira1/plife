# language: pt
# RN29 and RN30: the assessment entitlements are flags of each client.
@clientes @direitos
Funcionalidade: Direitos de avaliação do cliente
  Como treinador
  Quero ligar e desligar os direitos de avaliação de cada cliente
  Para registrar só as avaliações liberadas

  Contexto:
    Dado que estou autenticado como treinador
    E que existe o cliente "Elisa Direitos" na modalidade "PRESENCIAL"

  Cenário: Um cliente novo nasce com os direitos desligados
    Então o cliente "Elisa Direitos" tem o direito "POSTURE_ASSESSMENT" desligado
    E o cliente "Elisa Direitos" tem o direito "SKINFOLD_ASSESSMENT" desligado

  Cenário: Ligar e desligar um direito
    Quando ligo o direito "SKINFOLD_ASSESSMENT" do cliente "Elisa Direitos"
    Então o cliente "Elisa Direitos" tem o direito "SKINFOLD_ASSESSMENT" ligado
    E o cliente "Elisa Direitos" tem o direito "POSTURE_ASSESSMENT" desligado
    Quando desligo o direito "SKINFOLD_ASSESSMENT" do cliente "Elisa Direitos"
    Então o cliente "Elisa Direitos" tem o direito "SKINFOLD_ASSESSMENT" desligado
    E a exportação LGPD do cliente "Elisa Direitos" contém o cliente e o histórico de modalidade
