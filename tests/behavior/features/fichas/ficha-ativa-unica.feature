# language: pt
# Section 11.1 of the architecture (RN08, RN09, RN11).
@fichas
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

  Cenário: Ficha arquivada é somente leitura
    Dado que o cliente "Ana" tem a ficha "Hipertrofia" ativa
    Quando o treinador ativa a ficha "Força" para "Ana"
    E o treinador tenta alterar a ficha "Hipertrofia"
    Então a alteração é recusada como somente leitura
    E o cliente "Ana" tem exatamente uma ficha ativa
