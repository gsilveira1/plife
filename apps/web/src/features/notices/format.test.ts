import { describe, expect, it } from 'vitest';
import { bellLabel, formatBadgeCount, noticeText, relativeTime } from './format.ts';
import { makeNotice, NOTICE_NOW } from './testing.ts';

describe('formatBadgeCount', () => {
  it('hides the badge at 0', () => {
    expect(formatBadgeCount(0)).toBeNull();
  });

  it('shows 1 to 9 as the number', () => {
    expect(formatBadgeCount(1)).toBe('1');
    expect(formatBadgeCount(9)).toBe('9');
  });

  it('shows "9+" above 9', () => {
    expect(formatBadgeCount(10)).toBe('9+');
    expect(formatBadgeCount(250)).toBe('9+');
  });
});

describe('bellLabel', () => {
  it('gives the accessible name with the real count', () => {
    expect(bellLabel(0)).toBe('Avisos');
    expect(bellLabel(1)).toBe('Avisos, 1 não lido');
    expect(bellLabel(3)).toBe('Avisos, 3 não lidos');
    expect(bellLabel(12)).toBe('Avisos, 12 não lidos');
  });

  it('gives only "Avisos" when the count is not known', () => {
    expect(bellLabel(undefined)).toBe('Avisos');
  });
});

describe('noticeText', () => {
  it('writes the text of each type in pt-BR', () => {
    const name = { clientName: 'Ana' };
    expect(noticeText(makeNotice({ ...name, type: 'ANAMNESIS_SUBMITTED' }))).toBe(
      'Ana respondeu a anamnese',
    );
    expect(noticeText(makeNotice({ ...name, type: 'MEDICAL_CLEARANCE' }))).toBe(
      'Ana respondeu "sim" no PAR-Q+: precisa de liberação médica',
    );
    expect(noticeText(makeNotice({ ...name, type: 'ANAMNESIS_EXPIRED' }))).toBe(
      'A anamnese de Ana expirou sem resposta',
    );
    expect(noticeText(makeNotice({ ...name, type: 'CLIENT_OPTED_OUT' }))).toBe(
      'Ana pediu para parar as mensagens (SAIR)',
    );
    expect(noticeText(makeNotice({ type: 'OWN_NUMBER_DOWN' }))).toBe(
      'Seu número desconectou do WhatsApp',
    );
  });

  it('shows the occurrences when the notice groups more than one event', () => {
    expect(noticeText(makeNotice({ type: 'MESSAGE_FAILED', occurrences: 1 }))).toBe(
      '1 mensagem de WhatsApp com problema',
    );
    expect(noticeText(makeNotice({ type: 'MESSAGE_FAILED', occurrences: 3 }))).toBe(
      '3 mensagens de WhatsApp com problema',
    );
    expect(
      noticeText(makeNotice({ type: 'CLIENT_REPLIED', clientName: 'Carla', occurrences: 1 })),
    ).toBe('Carla mandou 1 mensagem no WhatsApp');
    expect(
      noticeText(makeNotice({ type: 'CLIENT_REPLIED', clientName: 'Carla', occurrences: 2 })),
    ).toBe('Carla mandou 2 mensagens no WhatsApp');
  });

  it('writes "Aluno removido" when the client name is null', () => {
    expect(noticeText(makeNotice({ type: 'ANAMNESIS_SUBMITTED', clientName: null }))).toBe(
      'Aluno removido respondeu a anamnese',
    );
  });

  it('writes the month of a quota notice from the group key', () => {
    expect(noticeText(makeNotice({ type: 'QUOTA_80', subjectKey: 'band:80:2026-12' }))).toBe(
      'Você usou 80% da cota de WhatsApp de dezembro',
    );
    expect(noticeText(makeNotice({ type: 'QUOTA_100', subjectKey: 'band:100:2026-11' }))).toBe(
      'A cota de WhatsApp de novembro acabou: envios automáticos parados',
    );
    expect(noticeText(makeNotice({ type: 'QUOTA_80', subjectKey: 'band:80' }))).toBe(
      'Você usou 80% da cota de WhatsApp de este mês',
    );
  });
});

describe('relativeTime', () => {
  const ago = (ms: number) => new Date(NOTICE_NOW.getTime() - ms).toISOString();

  it('writes the time since the last event in pt-BR', () => {
    expect(relativeTime(ago(20_000), NOTICE_NOW)).toBe('agora');
    expect(relativeTime(ago(12 * 60_000), NOTICE_NOW)).toBe('há 12 min');
    expect(relativeTime(ago(5 * 3_600_000), NOTICE_NOW)).toBe('há 5 h');
    expect(relativeTime(ago(3 * 86_400_000), NOTICE_NOW)).toBe('há 3 d');
  });

  it('writes "agora" for a time in the future (clock skew)', () => {
    expect(relativeTime(new Date(NOTICE_NOW.getTime() + 60_000).toISOString(), NOTICE_NOW)).toBe(
      'agora',
    );
  });
});
