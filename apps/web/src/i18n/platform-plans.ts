/**
 * pt-BR texts of the platform plans (slice `platform-plan-prices`, RN43): the read-only plan page of
 * the trainer and the money texts. One namespace: `platformPlans`. `pt-BR.ts` spreads this object.
 */
export const platformPlans = {
  platformPlans: {
    title: 'Planos da plataforma',
    subtitle: 'Limites e preços mensais da assinatura do PersonalLife.',
    clientsLabel: 'Clientes ativos',
    clientsUpTo: 'até {count}',
    noLimit: 'sem limite',
    priceLabel: 'Preço mensal',
    priceUndefined: 'a definir',
    whatsappLabel: 'WhatsApp (BotCenter)',
    whatsappIncluded: 'Incluído no plano',
    whatsappPaidAddon: 'Recurso pago avulso',
    whatsappAddonPrice: 'Add-on WhatsApp (BotCenter): {price}/mês',
    currentPlan: 'Seu plano atual',
    changeHint: 'Para mudar de plano, fale com a equipe do PersonalLife.',
    loadError: 'Não foi possível carregar os planos.',
  },
} as const;
