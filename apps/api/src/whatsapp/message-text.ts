import type { WhatsappMessageKind } from '@personallife/contracts';
import { ValidationError } from '../common/errors/domain-error';

export interface MessageTextInput {
  kind: WhatsappMessageKind;
  clientName: string;
  text?: string | undefined;
  url?: string | undefined;
}

/** The text of a message: the text of the trainer, or the default text of the kind (pt-BR product text). */
export function resolveWhatsappMessageText({ kind, clientName, text, url }: MessageTextInput) {
  if (text) return text;
  const firstName = clientName.trim().split(/\s+/)[0] || clientName;
  switch (kind) {
    case 'WORKOUT_REMINDER':
      return `Olá, ${firstName}! Seu treino atualizado já está disponível no PersonalLife 💪`;
    case 'MAGIC_LINK':
      return `Olá, ${firstName}! Acesse seu portal de treinos no PersonalLife${url ? `: ${url}` : '.'}`;
    case 'EVALUATION_REMINDER':
      return `Olá, ${firstName}! Passando para lembrar da sua avaliação física no PersonalLife 📋`;
    case 'CUSTOM':
      throw new ValidationError('Message text is required for CUSTOM messages', [
        { path: 'text', message: 'Required' },
      ]);
  }
}
