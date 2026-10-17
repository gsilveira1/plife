# language: pt
# RN25 e seção 8 da arquitetura: quem registra a execução e como ela foi feita, conforme a modalidade.
# Os passos criam o aluno e a ficha direto no banco (BDD_DATABASE_URL), porque são de outras fatias.
@treinos
Funcionalidade: Registro da execução conforme a modalidade
  Como treinador
  Quero que cada execução respeite a modalidade do aluno
  Para que consultoria só tenha treinos feitos sozinho pelo link

  Contexto:
    Dado que estou autenticado como treinador

  Esquema do Cenário: O treinador registra a sessão presencial de um aluno <modalidade>
    Dado que o aluno tem a modalidade "<modalidade>" e uma ficha ativa
    Quando o treinador registra uma sessão presencial completa do aluno
    Então a resposta tem o status 201
    E a sessão foi registrada por "TRAINER" no modo "IN_PERSON"

    Exemplos:
      | modalidade |
      | PRESENCIAL |
      | HIBRIDO    |

  Cenário: Consultoria recusa a sessão registrada pelo treinador
    Dado que o aluno tem a modalidade "CONSULTORIA" e uma ficha ativa
    Quando o treinador registra uma sessão presencial completa do aluno
    Então a resposta tem o status 409
    E o código do erro é "MODALITY_MODE_MISMATCH"

  Cenário: Consultoria aceita o treino sozinho pelo link e recusa o modo presencial
    Dado que o aluno tem a modalidade "CONSULTORIA" e uma ficha ativa
    E que o aluno abriu o link do cliente
    Quando o aluno inicia pelo link uma sessão no modo "IN_PERSON"
    Então a resposta tem o status 409
    E o código do erro é "MODALITY_MODE_MISMATCH"
    Quando o aluno inicia pelo link uma sessão no modo "SELF_GUIDED"
    Então a resposta tem o status 201
    E a sessão foi registrada por "CLIENT_LINK" no modo "SELF_GUIDED"
