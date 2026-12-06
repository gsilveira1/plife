import { NoticeType } from '@personallife/contracts';
import { describe, expect, it } from 'vitest';
import { ANAMNESIS_ROUTE_PATHS } from '../anamnesis/routes.tsx';
import { CLIENTS_PATH } from '../clients/routes.tsx';
import { PLATFORM_PLANS_ROUTE } from '../platform-plans/routes.tsx';
import { WHATSAPP_SETTINGS_ROUTE } from '../whatsapp/routes.tsx';
import { noticeTarget } from './targets.ts';
import { makeNotice } from './testing.ts';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const ANAMNESIS = '22222222-2222-4222-8222-222222222222';
const ids = { clientId: CLIENT, anamnesisId: ANAMNESIS };

describe('noticeTarget', () => {
  it('opens the anamnesis detail for a submitted anamnesis and a medical clearance', () => {
    const detail = ANAMNESIS_ROUTE_PATHS.detail.replace('$anamnesisId', ANAMNESIS);
    expect(noticeTarget(makeNotice({ ...ids, type: 'ANAMNESIS_SUBMITTED' }))).toEqual({
      to: detail,
      fallback: false,
    });
    expect(noticeTarget(makeNotice({ ...ids, type: 'MEDICAL_CLEARANCE' }))).toEqual({
      to: detail,
      fallback: false,
    });
  });

  it('opens the anamnesis requests of the client for an expired anamnesis', () => {
    expect(noticeTarget(makeNotice({ ...ids, type: 'ANAMNESIS_EXPIRED' }))).toEqual({
      to: ANAMNESIS_ROUTE_PATHS.list.replace('$clientId', CLIENT),
      fallback: false,
    });
  });

  it('opens the client page for the WhatsApp types of a client (fallback: no WhatsApp panel yet)', () => {
    for (const type of ['CLIENT_REPLIED', 'CLIENT_OPTED_OUT'] as const) {
      expect(noticeTarget(makeNotice({ ...ids, type, anamnesisId: null }))).toEqual({
        to: `${CLIENTS_PATH}/${CLIENT}`,
        fallback: true,
      });
    }
  });

  it('opens the WhatsApp settings for a failed message (fallback: no "Mensagens" page yet)', () => {
    expect(noticeTarget(makeNotice({ type: 'MESSAGE_FAILED', clientId: null }))).toEqual({
      to: WHATSAPP_SETTINGS_ROUTE,
      fallback: true,
    });
  });

  it('opens the WhatsApp settings for an own number that is down', () => {
    expect(noticeTarget(makeNotice({ type: 'OWN_NUMBER_DOWN', clientId: null }))).toEqual({
      to: WHATSAPP_SETTINGS_ROUTE,
      fallback: false,
    });
  });

  it('opens the platform plans for the quota types', () => {
    for (const type of ['QUOTA_80', 'QUOTA_100'] as const) {
      expect(noticeTarget(makeNotice({ type, clientId: null, anamnesisId: null }))).toEqual({
        to: PLATFORM_PLANS_ROUTE,
        fallback: false,
      });
    }
  });

  it('opens the client list when the notice has no client or no anamnesis (removed client)', () => {
    const none = { clientId: null, anamnesisId: null };
    for (const type of [
      'ANAMNESIS_SUBMITTED',
      'MEDICAL_CLEARANCE',
      'ANAMNESIS_EXPIRED',
      'CLIENT_REPLIED',
      'CLIENT_OPTED_OUT',
    ] as const) {
      expect(noticeTarget(makeNotice({ ...none, type }))).toEqual({
        to: CLIENTS_PATH,
        fallback: true,
      });
    }
  });

  it('AV-A1: opens the client list when the client of the notice is deleted (clientName null)', () => {
    for (const type of [
      'ANAMNESIS_SUBMITTED',
      'MEDICAL_CLEARANCE',
      'ANAMNESIS_EXPIRED',
      'CLIENT_REPLIED',
      'CLIENT_OPTED_OUT',
    ] as const) {
      expect(noticeTarget(makeNotice({ ...ids, type, clientName: null }))).toEqual({
        to: CLIENTS_PATH,
        fallback: true,
      });
    }
  });

  it('gives a target for every notice type', () => {
    for (const type of NoticeType.options) {
      expect(noticeTarget(makeNotice({ ...ids, type })).to).toMatch(/^\//);
    }
  });
});
