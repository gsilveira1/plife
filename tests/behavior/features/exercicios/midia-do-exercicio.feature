# language: pt
# Patch 1 (seção 15 da arquitetura): RN36, RN37 e RN38. Os cenários não precisam do worker de mídia.
@exercicios @midia
Funcionalidade: Mídia do exercício
  Como treinador
  Quero mostrar como se faz cada exercício com imagem ou vídeo
  Para que o aluno veja a mídia certa na ficha

  Contexto:
    Dado que estou autenticado como treinador
    E que o aluno tem uma ficha ativa com o exercício da plataforma "Remada curvada"

  Cenário: O vídeo do YouTube do treinador aparece na ficha do aluno
    Quando o treinador adiciona o vídeo do YouTube "https://youtu.be/dQw4w9WgXcQ" ao exercício "Remada curvada"
    Então a resposta tem o status 201
    E a ficha do aluno mostra no exercício "Remada curvada" o vídeo do YouTube "dQw4w9WgXcQ"

  Cenário: A mídia do treinador substitui a mídia da plataforma
    Dado que o exercício "Remada curvada" tem uma imagem da plataforma
    Então a ficha do aluno mostra no exercício "Remada curvada" somente a mídia da plataforma
    Quando o treinador adiciona o vídeo do YouTube "https://www.youtube.com/watch?v=dQw4w9WgXcQ" ao exercício "Remada curvada"
    Então a ficha do aluno mostra no exercício "Remada curvada" somente a mídia do treinador

  Cenário: A sétima mídia do exercício é recusada
    Dado que o treinador adicionou 6 vídeos do YouTube ao exercício "Remada curvada"
    Quando o treinador adiciona o vídeo do YouTube "https://youtu.be/dQw4w9WgXcQ" ao exercício "Remada curvada"
    Então a resposta tem o status 409
    E o código do erro é "MEDIA_LIMIT_REACHED"

  Cenário: Outro treinador não vê a mídia do treinador
    Dado que o treinador adicionou 1 vídeo do YouTube ao exercício "Remada curvada"
    Quando outro treinador lista a mídia do exercício "Remada curvada"
    Então a lista de mídia não tem mídia de outro tenant
