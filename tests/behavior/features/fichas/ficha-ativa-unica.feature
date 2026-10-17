# language: pt
# Section 11.1 of the architecture. Marked @wip until wave 2 (feature/exercises-sheets)
# delivers the sheets module. The default profile skips @wip scenarios.
@fichas @wip
Funcionalidade: Ficha ativa única
  Como treinador
  Quero que ativar uma ficha nova arquive a anterior
  Para que cada cliente tenha só uma ficha ativa (RN de ficha ativa única)

  Contexto:
    Dado que estou autenticado como treinador

  Cenário: Ativar nova ficha arquiva a anterior
    Dado que o cliente "Ana" tem a ficha "Hipertrofia" ativa
    Quando o treinador ativa a ficha "Força" para "Ana"
    Então a ficha "Força" fica ativa
    E a ficha "Hipertrofia" fica arquivada no histórico
