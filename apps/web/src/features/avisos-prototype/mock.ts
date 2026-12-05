/** PROTOTYPE (throwaway, plife #23): fictitious Avisos. Text is rendered from type + object, as decided in #20. */
export type AvisoType =
  | 'PARQ'
  | 'ANAMNESE_RESPONDIDA'
  | 'MSG_PROBLEMA'
  | 'NUMERO_DESCONECTADO'
  | 'COTA_80'
  | 'COTA_100'
  | 'ALUNO_RESPONDEU'
  | 'ALUNO_PAROU'
  | 'ANAMNESE_EXPIROU';

export interface Aviso {
  id: string;
  type: AvisoType;
  /** Object label (student first name, number suffix, month). Never stored in the real Aviso. */
  subject: string;
  count: number;
  read: boolean;
  resolved: boolean;
  /** Minutes ago of the last occurrence. */
  ago: number;
}

export const URGENT: AvisoType[] = ['PARQ', 'NUMERO_DESCONECTADO', 'COTA_100'];

export const META: Record<AvisoType, { icon: string; text: (a: Aviso) => string; action: string; target: string }> = {
  PARQ: { icon: '⚕️', text: (a) => `${a.subject} respondeu "sim" no PAR-Q+: precisa de liberação médica`, action: 'Ver anamnese', target: 'a anamnese do aluno' },
  ANAMNESE_RESPONDIDA: { icon: '📋', text: (a) => `${a.subject} respondeu a anamnese`, action: 'Ver anamnese', target: 'a anamnese do aluno' },
  MSG_PROBLEMA: { icon: '⚠️', text: (a) => `${a.count} ${a.count === 1 ? 'mensagem' : 'mensagens'} de WhatsApp com problema`, action: 'Ver mensagens', target: 'Mensagens filtrado por "com problema"' },
  NUMERO_DESCONECTADO: { icon: '📵', text: (a) => `Seu número (…${a.subject}) desconectou do WhatsApp`, action: 'Parear de novo', target: 'Configurar WhatsApp › Remetente' },
  COTA_80: { icon: '📊', text: (a) => `Você usou 80% da cota de WhatsApp de ${a.subject}`, action: 'Ver planos', target: 'Planos da plataforma' },
  COTA_100: { icon: '⛔', text: (a) => `A cota de WhatsApp de ${a.subject} acabou: envios automáticos parados`, action: 'Ver planos', target: 'Planos da plataforma' },
  ALUNO_RESPONDEU: { icon: '💬', text: (a) => `${a.subject} mandou ${a.count} ${a.count === 1 ? 'mensagem' : 'mensagens'} no WhatsApp`, action: 'Abrir conversa', target: 'o painel de WhatsApp do aluno' },
  ALUNO_PAROU: { icon: '🔕', text: (a) => `${a.subject} pediu para parar as mensagens (SAIR)`, action: 'Ver aluno', target: 'o painel de WhatsApp do aluno' },
  ANAMNESE_EXPIROU: { icon: '⌛', text: (a) => `A anamnese de ${a.subject} expirou sem resposta`, action: 'Pedir de novo', target: 'o pedido de anamnese do aluno' },
};

export const INITIAL: Aviso[] = [
  { id: '1', type: 'NUMERO_DESCONECTADO', subject: '4321', count: 1, read: false, resolved: false, ago: 12 },
  { id: '2', type: 'PARQ', subject: 'Ana', count: 1, read: false, resolved: false, ago: 40 },
  { id: '3', type: 'ALUNO_RESPONDEU', subject: 'Carla', count: 2, read: false, resolved: false, ago: 55 },
  { id: '4', type: 'MSG_PROBLEMA', subject: '', count: 3, read: false, resolved: false, ago: 90 },
  { id: '5', type: 'ANAMNESE_RESPONDIDA', subject: 'Bruno', count: 1, read: true, resolved: false, ago: 60 * 5 },
  { id: '6', type: 'COTA_80', subject: 'dezembro', count: 1, read: true, resolved: false, ago: 60 * 26 },
  { id: '7', type: 'ALUNO_PAROU', subject: 'Diego', count: 1, read: false, resolved: false, ago: 60 * 30 },
  { id: '8', type: 'ANAMNESE_EXPIROU', subject: 'Elisa', count: 1, read: true, resolved: false, ago: 60 * 50 },
  { id: '9', type: 'NUMERO_DESCONECTADO', subject: '4321', count: 1, read: true, resolved: true, ago: 60 * 24 * 4 },
  { id: '10', type: 'COTA_100', subject: 'novembro', count: 1, read: true, resolved: true, ago: 60 * 24 * 6 },
];

export function agoLabel(min: number) {
  if (min < 60) return `há ${min} min`;
  if (min < 60 * 24) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 60 / 24)} d`;
}

export function dayGroup(min: number) {
  if (min < 60 * 24) return 'Hoje';
  if (min < 60 * 48) return 'Ontem';
  return 'Esta semana';
}
