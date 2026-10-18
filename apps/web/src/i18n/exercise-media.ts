/**
 * pt-BR texts of the exercise media (patch 1, section 15). One namespace: `media`, in two parts:
 * - `exerciseMediaClient`: the thumbnail, the "Como fazer" sheet, the offline notice, and the link to the
 *   "Sobre" page. The client page loads this part.
 * - `exerciseMediaTrainer`: the "Mídia" section of the trainer area and of the admin console, and the
 *   "Sobre" page. The client page does not load this part.
 */
export const exerciseMediaClient = {
  media: {
    // Thumbnail and "Como fazer" sheet (section 15.4)
    openHowTo: 'Ver mídia de {name}',
    howTo: 'Como fazer',
    howToName: 'Como fazer: {name}',
    carousel: 'Mídia do exercício',
    carouselRole: 'carrossel',
    slideRole: 'slide',
    slideOf: '{index} de {total}',
    previous: 'Mídia anterior',
    next: 'Próxima mídia',
    pauseAnimation: 'Pausar animação',
    playAnimation: 'Retomar animação',
    playVideo: 'Reproduzir vídeo',
    pauseVideo: 'Pausar vídeo',
    youtubeOffline: 'Precisa de internet para ver este vídeo',
    steps: 'Passo a passo',
    trainerNote: 'Observação do seu personal',
    credit: 'Crédito da mídia',
    fallbackOffline: 'Mídia indisponível sem internet.',
    fallbackFailed: 'Não foi possível carregar a mídia.',
    // Offline pre-download (section 15.5)
    offlineStart: 'Baixando a mídia para usar offline.',
    offlineProgress: 'Baixando mídia para usar offline: {done} de {total}',
    offlineReady: 'Mídia pronta para usar offline',
    offlinePartialOptional:
      'Os vídeos dos outros treinos baixam só numa conexão rápida e sem limite de dados.',
    offlinePartialFailed: 'Alguns arquivos não baixaram. Tente de novo com internet.',
    offlinePartialQuota:
      'O aparelho está sem espaço para guardar a mídia. Libere espaço e tente de novo.',
    offlinePartialBudget:
      'A mídia da ficha passa do limite de 300 MB do modo offline. Uma parte fica só online.',
    offlineDownloadAll: 'Baixar tudo agora',
    // Footer of the client page
    about: 'Sobre',
    opensNewWindow: '(abre em nova janela)',
  },
} as const;

export const exerciseMediaTrainer = {
  media: {
    // "Mídia" section (trainer area and admin console)
    sectionTitle: 'Mídia',
    sectionHint: 'Imagens, vídeos curtos ou links do YouTube que o cliente vê em "Como fazer".',
    platformTitle: 'Mídia da biblioteca',
    platformHint: 'Seus clientes veem esta mídia enquanto você não enviar a sua.',
    platformEmpty: 'Este exercício não tem mídia da biblioteca.',
    tenantTitle: 'Sua mídia',
    tenantVisible: 'Seus clientes veem a sua mídia no lugar da mídia da biblioteca.',
    useMine: 'Usar minha mídia',
    empty: 'Nenhuma mídia ainda.',
    loadError: 'Não foi possível carregar a mídia.',
    count: '{count} de {max} mídias',
    pollTimeout: 'O processamento está demorando mais que o normal. Verifique de novo mais tarde.',
    pollRetry: 'Verificar de novo',
    // Upload
    dropzone: 'Arraste uma imagem ou um vídeo para cá',
    dropzoneHint: 'Imagem até {imageMb} MB. Vídeo até {videoMb} MB e {videoSeconds} segundos.',
    chooseFile: 'Escolher arquivo',
    videoTextHint:
      'Os vídeos não têm som. Escreva uma legenda ou preencha o passo a passo do exercício.',
    caption: 'Legenda (opcional)',
    captionHint: 'Por exemplo: Posição inicial',
    rights: 'Declaro que tenho o direito de usar esta mídia (termo de uso).',
    rightsRequired: 'Confirme que você tem o direito de usar a mídia.',
    fileWaitsForRights: 'O arquivo {name} será enviado quando você confirmar.',
    uploading: 'Enviando {name}: {percent}%',
    uploadStarted: 'Enviando {name}.',
    uploadProgressLabel: 'Progresso do envio de {name}',
    uploaded: 'Mídia enviada. O processamento começou.',
    youtubeLabel: 'Link do YouTube',
    youtubePlaceholder: 'https://www.youtube.com/watch?v=…',
    youtubeAdd: 'Adicionar vídeo',
    youtubeAdded: 'Vídeo do YouTube adicionado.',
    youtubeInvalid: 'Informe um link de vídeo do YouTube.',
    // Client checks (RN36, RN40)
    errorType: 'Formato não aceito. Envie JPG, PNG, WebP, GIF, MP4 ou MOV.',
    errorImageSize: 'A imagem passa de {mb} MB.',
    errorVideoSize: 'O vídeo passa de {mb} MB.',
    errorVideoLength: 'O vídeo passa de {seconds} segundos.',
    errorEmpty: 'O arquivo está vazio.',
    errorLimit: 'Este exercício já tem {max} mídias. Remova uma para enviar outra.',
    errorInFlight: 'Aguarde o processamento das mídias enviadas antes de enviar outras.',
    errorUploadNetwork: 'O envio falhou por falta de conexão. Tente novamente.',
    errorUploadRejected: 'O armazenamento recusou o arquivo. Tente novamente.',
    // Items
    kindIMAGE: 'Imagem',
    kindVIDEO: 'Vídeo',
    kindYOUTUBE: 'YouTube',
    statusPENDING: 'Aguardando envio',
    statusPROCESSING: 'Processando…',
    statusREADY: 'Pronta',
    statusFAILED: 'Falhou',
    failUNSUPPORTED_TYPE: 'O arquivo não é uma imagem ou um vídeo aceito.',
    failTOO_LARGE: 'O arquivo é maior que o limite.',
    failTOO_LONG: 'O vídeo é mais longo que 60 segundos.',
    failCORRUPT_FILE: 'Não foi possível ler o arquivo. Ele pode estar corrompido.',
    failUPLOAD_MISSING: 'O envio não terminou. Envie o arquivo de novo.',
    failPROCESSING_ERROR: 'Erro no processamento. Envie o arquivo de novo.',
    itemLabel: 'Mídia {position}: {kind}',
    announceReady: 'Mídia {position} pronta.',
    announceFailed: 'Mídia {position} falhou: {reason}',
    moveUp: 'Mover mídia {position} para cima',
    moveDown: 'Mover mídia {position} para baixo',
    moved: 'Mídia movida para a posição {position}.',
    remove: 'Remover mídia {position}',
    removeTitle: 'Remover esta mídia?',
    removeBody: 'Ela some da página do cliente na próxima sincronização.',
    removeConfirm: 'Remover',
    removed: 'Mídia removida.',
    dragHandle: 'Arraste para mudar a ordem',
    // Storage of the plan (section 15.3)
    storageLabel: 'Armazenamento do plano',
    storageUse: '{used} de {limit} usados',
    // "Sobre" page (section 8.3)
    aboutTitle: 'Sobre o PersonalLife',
    aboutBody:
      'O PersonalLife é um CRM para personal trainers, entregue como aplicativo instalável (PWA).',
    creditsTitle: 'Créditos',
    creditsExercises:
      'A biblioteca padrão de exercícios e as suas ilustrações vêm da RepDB (edição gratuita), com tradução para o português do Brasil feita pela equipe do PersonalLife.',
    creditsLink: 'Crédito obrigatório da licença:',
  },
} as const;
