# language: pt
# Review S8 (section 16.4): the sign-up answers 202 for every e-mail, after the same floor. The account
# exists only after the e-mail confirmation. The auth.mail job keeps only ids in pgboss.job.
# Wave C: the person chooses the password on the confirmation page (HITL decision). A second sign-up of an
# open e-mail changes nothing (P2-S1). The terms version must be the current version (P2-S6).
@auth @s8
Funcionalidade: Cadastro do treinador com confirmação por e-mail
  Como treinador
  Quero confirmar meu e-mail antes de usar a conta
  Para que ninguém crie uma conta com o meu e-mail nem descubra quem já tem conta

  Cenário: Um e-mail novo recebe 202 e a conta só existe depois da confirmação
    Quando peço o cadastro com um e-mail novo
    Então a resposta tem o status 202
    E a resposta do cadastro é "CONFIRMATION_SENT"
    E não existe conta com o e-mail do cadastro
    E o job de e-mail do cadastro guarda só ids
    Quando confirmo o cadastro com o link do e-mail
    Então a resposta tem o status 200
    E a confirmação abre a sessão do novo treinador

  Cenário: Um e-mail que já tem conta recebe a mesma resposta
    Dado que estou autenticado como treinador
    Quando peço o cadastro com o e-mail do treinador autenticado
    Então a resposta tem o status 202
    E a resposta do cadastro é "CONFIRMATION_SENT"

  Cenário: O link de confirmação só vale uma vez
    Dado que um treinador confirmou o cadastro
    Quando confirmo o cadastro de novo com o mesmo link
    Então a resposta tem o status 404
    E o código do erro é "REGISTRATION_TOKEN_INVALID"

  Cenário: Um link desconhecido é recusado
    Quando confirmo o cadastro com um link desconhecido
    Então a resposta tem o status 404
    E o código do erro é "REGISTRATION_TOKEN_INVALID"

  Cenário: Um segundo cadastro do mesmo e-mail não troca os dados do primeiro
    Quando peço o cadastro com um e-mail novo
    E outra pessoa pede o cadastro com o mesmo e-mail e o nome "Outra Pessoa"
    Então a resposta tem o status 202
    Quando confirmo o cadastro com o link do e-mail
    Então a resposta tem o status 200
    E a sessão da confirmação tem o nome do primeiro cadastro

  Cenário: Uma versão antiga dos termos é recusada
    Quando peço o cadastro com uma versão antiga dos termos
    Então a resposta tem o status 409
    E o código do erro é "TERMS_VERSION_MISMATCH"
    E não existe conta com o e-mail do cadastro
