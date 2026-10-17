# language: pt
# Section 8.1 of the architecture: the reference case of the product spreadsheet, for both sexes.
@avaliacoes
Funcionalidade: Avaliação de dobras cutâneas
  Como treinador
  Quero registrar as dobras e as perimetrias de um cliente
  Para obter a composição corporal pela planilha de referência (RN31, RN32, RN34)

  Contexto:
    Dado que estou autenticado como treinador

  Esquema do Cenário: Caso de referência da seção 8.1
    Dado que existe um cliente "<nome>" do sexo "<sexo>" com o direito a dobras ligado
    Quando o treinador registra uma avaliação de dobras com 34 anos, 52 kg e as dobras 5, 7, 3, 5, 10, 3 e 11
    Então a resposta tem o status 201
    E a avaliação registrada tem <gordura>% de gordura
    E a avaliação registrada guarda o protocolo "JP7_SIRI" e a versão do cálculo
    E a avaliação registrada tem o peso ideal de <pesoIdeal> kg

    Exemplos:
      | nome          | sexo   | gordura | pesoIdeal |
      | Bruno Dobras  | MALE   | 6.59    | 57.15     |
      | Ana Dobras    | FEMALE | 11.30   | 61.50     |

  Cenário: Prévia do cálculo sem gravar
    Quando o treinador pede a prévia do cálculo para o sexo "FEMALE" com 34 anos, 52 kg e as dobras 5, 7, 3, 5, 10, 3 e 11
    Então a resposta tem o status 200
    E a prévia tem 11.30% de gordura
