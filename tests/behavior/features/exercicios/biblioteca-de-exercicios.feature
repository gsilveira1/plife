# language: pt
# Section 8.3: the platform library (RepDB, pt-BR) plus the exercises of each tenant.
@exercicios
Funcionalidade: Biblioteca de exercícios
  Como treinador
  Quero buscar na biblioteca padrão e nos meus exercícios
  Para montar fichas com exercícios da plataforma e meus

  Contexto:
    Dado que estou autenticado como treinador
    E que a biblioteca padrão de exercícios está carregada

  Cenário: A busca encontra exercícios da biblioteca e do treinador
    Dado que o treinador criou o exercício "Agachamento na caixa"
    Quando o treinador busca exercícios por "a"
    Então a resposta contém exercícios da biblioteca
    E a resposta contém o exercício "Agachamento na caixa"

  Cenário: A busca somente entre os meus exercícios exclui a biblioteca
    Dado que o treinador criou o exercício "Agachamento na caixa"
    Quando o treinador busca exercícios por "caixa" somente entre os seus
    Então a resposta não contém exercícios da biblioteca
    E a resposta contém o exercício "Agachamento na caixa"
    E todos os exercícios da resposta contêm "caixa" no nome

  Cenário: A biblioteca da plataforma é somente leitura para o treinador
    Quando o treinador tenta alterar o exercício da biblioteca "Abdominal"
    Então a alteração é recusada porque a biblioteca é da plataforma
