/**
 * pt-BR texts of the settings of the "Conta" page (notices plan, step 6: the urgent notice e-mail).
 * One namespace: `accountSettings`. `pt-BR.ts` spreads this object.
 */
export const accountSettings = {
  accountSettings: {
    noticeEmailTitle: 'Avisos por e-mail',
    noticeEmailLabel: 'Avisos urgentes por e-mail',
    noticeEmailHint:
      'Quando o seu número do WhatsApp cair ou o limite de mensagens do mês acabar, enviamos um e-mail 5 minutos depois, se você ainda não tiver visto o aviso. No máximo um e-mail de cada tipo a cada 24 horas.',
    on: 'Ligado',
    off: 'Desligado',
    saving: 'Salvando…',
    savedOn: 'Avisos urgentes por e-mail ligados.',
    savedOff: 'Avisos urgentes por e-mail desligados.',
    loadError: 'Não foi possível carregar as suas preferências.',
  },
} as const;
