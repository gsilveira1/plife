# language: pt
# RN14: the PIN of the client opens the link. LGPD: the delete revokes the links and hides the client.
@clientes @lgpd
Funcionalidade: PIN do cliente e exclusão LGPD
  Como treinador
  Quero definir o PIN do cliente e excluir os dados do cliente quando ele pede
  Para proteger o link de treino e cumprir a LGPD

  Contexto:
    Dado que estou autenticado como treinador
    E que existe o cliente "Fábio PIN" na modalidade "CONSULTORIA" com o PIN "123456"
    E que o cliente "Fábio PIN" tem um link de cliente

  Cenário: O PIN do cadastro abre o link
    Então o cliente "Fábio PIN" tem PIN
    E o link do cliente "Fábio PIN" abre com o PIN "123456"

  Cenário: Trocar o PIN invalida o PIN anterior
    Quando troco o PIN do cliente "Fábio PIN" para "654321"
    Então a resposta tem o status 204
    E o link do cliente "Fábio PIN" abre com o PIN "654321"
    E o link do cliente "Fábio PIN" recusa o PIN "123456"

  Cenário: Excluir o cliente revoga o link e esconde o cliente
    Quando excluo o cliente "Fábio PIN"
    Então a resposta tem o status 204
    E o cliente "Fábio PIN" não é encontrado
    E o link do cliente "Fábio PIN" está revogado
