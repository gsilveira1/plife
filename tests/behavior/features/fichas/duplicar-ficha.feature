# language: pt
# RN12: a sheet is reused by a copy, even for another client of the same tenant.
@fichas
Funcionalidade: Duplicar ficha
  Como treinador
  Quero duplicar uma ficha, inclusive de outro cliente
  Para reaproveitar a prescrição sem alterar a original

  Contexto:
    Dado que estou autenticado como treinador

  Cenário: A cópia nasce como rascunho para outro cliente
    Dado que o cliente "Ana" tem a ficha "Hipertrofia" ativa
    E que o cliente "Bruno" existe
    Quando o treinador duplica a ficha "Hipertrofia" para "Bruno"
    Então a cópia de "Hipertrofia" nasce como rascunho para "Bruno"
    E a ficha "Hipertrofia" continua como estava

  Cenário: A cópia para o mesmo cliente não mexe na ficha ativa
    Dado que o cliente "Ana" tem a ficha "Base" ativa
    Quando o treinador duplica a ficha "Base" para "Ana"
    Então a cópia de "Base" nasce como rascunho para "Ana"
    E o cliente "Ana" tem exatamente uma ficha ativa
