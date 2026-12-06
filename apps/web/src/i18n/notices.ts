/**
 * pt-BR texts of the notice bell (notices plan, step 5, variant A of the prototype). One namespace:
 * `notices`. `pt-BR.ts` spreads this object. The PWA writes the text of a notice from its type (RC05).
 */
export const notices = {
  notices: {
    title: 'Avisos',
    bellLabel: 'Avisos',
    bellLabelOne: 'Avisos, 1 não lido',
    bellLabelMany: 'Avisos, {count} não lidos',
    tabsLabel: 'Filtro dos avisos',
    tabUnread: 'Não lidos ({count})',
    tabAll: 'Todos',
    markAll: 'Marcar todos como lidos',
    close: 'Fechar',
    empty: 'Nenhum aviso novo. Tudo em dia.',
    loading: 'Carregando avisos…',
    loadMore: 'Carregar mais',
    unread: 'não lido',
    urgent: 'urgente',
    resolved: 'resolvido',
    removedClient: 'Aluno removido',
    countError: 'Não foi possível atualizar o contador de avisos.',
    listError: 'Não foi possível carregar os avisos.',
    markReadError: 'Não foi possível marcar o aviso como lido.',
    markAllError: 'Não foi possível marcar os avisos como lidos.',
    retry: 'Tentar de novo',
    time: {
      now: 'agora',
      minutes: 'há {count} min',
      hours: 'há {count} h',
      days: 'há {count} d',
    },
    text: {
      ANAMNESIS_SUBMITTED: '{name} respondeu a anamnese',
      MEDICAL_CLEARANCE: '{name} respondeu "sim" no PAR-Q+: precisa de liberação médica',
      ANAMNESIS_EXPIRED: 'A anamnese de {name} expirou sem resposta',
      MESSAGE_FAILED_ONE: '1 mensagem de WhatsApp com problema',
      MESSAGE_FAILED_MANY: '{count} mensagens de WhatsApp com problema',
      CLIENT_REPLIED_ONE: '{name} mandou 1 mensagem no WhatsApp',
      CLIENT_REPLIED_MANY: '{name} mandou {count} mensagens no WhatsApp',
      CLIENT_OPTED_OUT: '{name} pediu para parar as mensagens (SAIR)',
      OWN_NUMBER_DOWN: 'Seu número desconectou do WhatsApp',
      QUOTA_80: 'Você usou 80% da cota de WhatsApp de {month}',
      QUOTA_100: 'A cota de WhatsApp de {month} acabou: envios automáticos parados',
      currentMonth: 'este mês',
    },
  },
} as const;
