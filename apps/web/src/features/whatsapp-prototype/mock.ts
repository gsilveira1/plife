/**
 * PROTOTYPE (throwaway): mock data for the WhatsApp screens of the tenant. Answers ticket
 * "Prototipar as telas de WhatsApp do tenant" (plife #11). Nothing here talks to the API.
 */

export type SenderKind = 'platform' | 'own';
export type OwnStatus = 'none' | 'pairing' | 'connected' | 'disconnected';

export type NotificationType = 'anamnesis' | 'clientLink' | 'newSheet' | 'anamnesisReminder';

export interface NotificationDef {
  type: NotificationType;
  label: string;
  trigger: string;
  template: string;
}

export const TENANT = {
  name: 'Studio Ana Lima',
  whatsappName: 'Ana Lima Personal',
  plan: 'START',
  quota: 500,
  used: 137,
  timezone: 'America/Sao_Paulo',
  dnd: { from: '21:00', to: '08:00' },
  pauseOverdue: true,
};

export const FOOTER = (name: string) => `Mensagem automática da PersonalLife em nome de ${name}`;

export const NOTIFICATIONS: NotificationDef[] = [
  {
    type: 'anamnesis',
    label: 'Pedido de anamnese',
    trigger: 'Quando você cria ou reabre uma anamnese',
    template:
      'Oi, {primeiro_nome}! {nome_treinador} pediu que você preencha sua anamnese antes do próximo treino: {link}\nO link vale até {validade}. Use o PIN que seu personal te passou.',
  },
  {
    type: 'clientLink',
    label: 'Link do aluno',
    trigger: 'Quando você gera ou troca o link do aluno',
    template:
      'Oi, {primeiro_nome}! Este é o seu acesso aos treinos com {nome_treinador}: {link}\nGuarde esta mensagem. Use o PIN que seu personal te passou.',
  },
  {
    type: 'newSheet',
    label: 'Ficha nova',
    trigger: 'Quando você ativa uma ficha',
    template:
      '{primeiro_nome}, sua ficha nova está pronta! Abra pelo seu link: {link}\nBons treinos!',
  },
  {
    type: 'anamnesisReminder',
    label: 'Lembrete de anamnese',
    trigger: '2 dias antes de a anamnese vencer',
    template:
      'Oi, {primeiro_nome}! Sua anamnese ainda está pendente e vence em {validade}: {link}',
  },
];

export const SAMPLE_VARS = {
  primeiro_nome: 'Bruno',
  nome_treinador: 'Ana Lima',
  link: 'https://personallife.app/l/exemplo',
  validade: '05/12',
};

export function fill(template: string, vars: Record<string, string> = SAMPLE_VARS): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

export type ClientWaState = 'authorized' | 'notAuthorized' | 'optedOut' | 'noPhone';

export interface MockClient {
  id: string;
  name: string;
  phone: string | null;
  status: 'ACTIVE' | 'OVERDUE' | 'INACTIVE';
  wa: ClientWaState;
  /** Types turned off for this client (exceptions; all on by default). */
  off: NotificationType[];
  confirmedOnLink: boolean;
}

export const CLIENTS: MockClient[] = [
  { id: 'c1', name: 'Bruno Costa', phone: '(51) 99812-3344', status: 'ACTIVE', wa: 'authorized', off: [], confirmedOnLink: true },
  { id: 'c2', name: 'Carla Mendes', phone: '(51) 99654-1020', status: 'ACTIVE', wa: 'authorized', off: ['anamnesisReminder'], confirmedOnLink: false },
  { id: 'c3', name: 'Diego Rocha', phone: '(51) 98101-7788', status: 'ACTIVE', wa: 'optedOut', off: [], confirmedOnLink: true },
  { id: 'c4', name: 'Elisa Prado', phone: '(51) 99230-5566', status: 'ACTIVE', wa: 'notAuthorized', off: [], confirmedOnLink: false },
  { id: 'c5', name: 'Fábio Nunes', phone: '(51) 99777-0011', status: 'OVERDUE', wa: 'authorized', off: [], confirmedOnLink: true },
  { id: 'c6', name: 'Gabi Torres', phone: null, status: 'ACTIVE', wa: 'noPhone', off: [], confirmedOnLink: false },
];

export const WA_STATE_LABEL: Record<ClientWaState, string> = {
  authorized: 'Autorizado',
  notAuthorized: 'Sem autorização',
  optedOut: 'Pediu para sair',
  noPhone: 'Sem telefone',
};

export type MsgStatus =
  | 'queued'
  | 'deferred'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'blocked'
  | 'cancelled'
  | 'received';

export const STATUS_LABEL: Record<MsgStatus, string> = {
  queued: 'Na fila',
  deferred: 'Adiada',
  sent: 'Enviada',
  delivered: 'Entregue',
  read: 'Lida',
  failed: 'Falhou',
  blocked: 'Bloqueada',
  cancelled: 'Cancelada',
  received: 'Recebida',
};

export const PROBLEM: MsgStatus[] = ['failed', 'blocked'];

export interface MockMessage {
  id: string;
  clientId: string;
  type: NotificationType | 'reply' | 'consent';
  direction: 'out' | 'in' | 'event';
  mode?: 'auto' | 'manual';
  sender: SenderKind;
  status: MsgStatus;
  reason?: string;
  at: string;
  text: string;
}

export const MESSAGES: MockMessage[] = [
  { id: 'm1', clientId: 'c1', type: 'anamnesis', direction: 'out', mode: 'auto', sender: 'platform', status: 'deferred', reason: 'Não perturbe até 08:00', at: 'hoje 22:14', text: fill(NOTIFICATIONS[0]!.template) },
  { id: 'm2', clientId: 'c2', type: 'newSheet', direction: 'out', mode: 'manual', sender: 'platform', status: 'queued', at: 'hoje 18:02', text: fill(NOTIFICATIONS[2]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Carla' }) },
  { id: 'm3', clientId: 'c5', type: 'newSheet', direction: 'out', mode: 'auto', sender: 'platform', status: 'blocked', reason: 'Sem PIN', at: 'hoje 15:40', text: fill(NOTIFICATIONS[2]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Fábio' }) },
  { id: 'm4', clientId: 'c1', type: 'reply', direction: 'in', sender: 'platform', status: 'received', at: 'hoje 11:05', text: 'Valeu, Ana! Preencho hoje à noite 💪' },
  { id: 'm5', clientId: 'c1', type: 'clientLink', direction: 'out', mode: 'auto', sender: 'platform', status: 'read', at: 'hoje 10:31', text: fill(NOTIFICATIONS[1]!.template) },
  { id: 'm6', clientId: 'c3', type: 'consent', direction: 'event', sender: 'platform', status: 'received', at: 'ontem 19:20', text: 'Diego respondeu SAIR. Não recebe mais mensagens de Ana Lima Personal.' },
  { id: 'm7', clientId: 'c3', type: 'anamnesisReminder', direction: 'out', mode: 'auto', sender: 'platform', status: 'delivered', at: 'ontem 09:00', text: fill(NOTIFICATIONS[3]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Diego' }) },
  { id: 'm8', clientId: 'c4', type: 'anamnesis', direction: 'out', mode: 'manual', sender: 'platform', status: 'failed', reason: 'Número sem WhatsApp', at: 'ontem 08:47', text: fill(NOTIFICATIONS[0]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Elisa' }) },
  { id: 'm9', clientId: 'c2', type: 'anamnesis', direction: 'out', mode: 'auto', sender: 'platform', status: 'cancelled', reason: 'Anamnese já respondida', at: '27/11 14:10', text: fill(NOTIFICATIONS[0]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Carla' }) },
  { id: 'm10', clientId: 'c2', type: 'consent', direction: 'event', sender: 'platform', status: 'received', at: '26/11 16:00', text: 'Você registrou que Carla autorizou receber WhatsApp (termo v1).' },
  { id: 'm11', clientId: 'c2', type: 'clientLink', direction: 'out', mode: 'auto', sender: 'platform', status: 'read', at: '26/11 16:01', text: fill(NOTIFICATIONS[1]!.template, { ...SAMPLE_VARS, primeiro_nome: 'Carla' }) },
];

export const TYPE_LABEL: Record<MockMessage['type'], string> = {
  anamnesis: 'Pedido de anamnese',
  clientLink: 'Link do aluno',
  newSheet: 'Ficha nova',
  anamnesisReminder: 'Lembrete de anamnese',
  reply: 'Resposta do aluno',
  consent: 'Consentimento',
};

export const clientName = (id: string) => CLIENTS.find((c) => c.id === id)?.name ?? '?';
export const problemCount = () => MESSAGES.filter((m) => PROBLEM.includes(m.status)).length;
