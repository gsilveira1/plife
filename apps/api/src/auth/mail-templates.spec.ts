import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAIL_COLORS,
  MAIL_TEMPLATES,
  escapeHtml,
  formatValidity,
  hslToHex,
  renderMail,
} from './mail-templates';
import type { MailTemplateData } from './mail-templates';

const URL_WITH_TOKEN = 'https://app.personallife.com.br/confirm-registration#token=abc_DEF-123';
const ACCOUNT_URL = 'https://app.personallife.com.br/app/account';
/** The auth templates ignore `tenantName` and `accountUrl`; the notice templates need them. */
const DATA: MailTemplateData = {
  url: URL_WITH_TOKEN,
  validForMinutes: 1440,
  tenantName: 'Studio Ana',
  accountUrl: ACCOUNT_URL,
};

/** Counts the opening and the closing tags of `tag`. */
function tagBalance(html: string, tag: string): { open: number; close: number } {
  const open = (html.match(new RegExp(`<${tag}[\\s>]`, 'g')) ?? []).length;
  const close = (html.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
  return { open, close };
}

/** The light theme tokens of the PWA (`apps/web/src/styles/tokens.css`), as `hsl(h, s%, l%)`. */
function pwaTokens(): Record<string, string> {
  const css = readFileSync(
    join(__dirname, '..', '..', '..', 'web', 'src', 'styles', 'tokens.css'),
    'utf8',
  );
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const hues: Record<string, string> = {};
  for (const match of root.matchAll(/--(hue-[a-z]+):\s*(\d+);/g)) hues[match[1]!] = match[2]!;
  const out: Record<string, string> = {};
  for (const match of root.matchAll(
    /--([a-z-]+):\s*hsl\(var\(--(hue-[a-z]+)\) (\d+)% (\d+)%\);/g,
  )) {
    out[match[1]!] = `hsl(${hues[match[2]!]}, ${match[3]}%, ${match[4]}%)`;
  }
  return out;
}

describe('renderMail (section 16.4, CLAUDE.md 1.A)', () => {
  it.each(MAIL_TEMPLATES)(
    '%s: table layout, inline CSS, closed tags, and a text version',
    (name) => {
      const mail = renderMail(name, DATA);
      expect(mail.subject).toMatch(/PersonalLife/);
      expect(mail.html).toMatch(/^<!DOCTYPE html>/);
      expect(mail.html).toContain('<html lang="pt-BR">');
      expect(mail.html).toContain('<table role="presentation"');
      expect(mail.html).not.toMatch(/<style|<link|<script|class=/);
      for (const tag of ['html', 'body', 'table', 'tr', 'td', 'p', 'a', 'h1', 'title', 'head']) {
        const balance = tagBalance(mail.html, tag);
        expect(balance.open, tag).toBeGreaterThan(0);
        expect(balance.close, tag).toBe(balance.open);
      }
      // Void elements are closed in the XHTML way.
      expect(mail.html).not.toMatch(/<meta(?![^>]*\/>)/);
      // The colors are HSL tokens. The only hex value is the bgcolor fallback of the button (Outlook).
      const hex = [...mail.html.matchAll(/#[0-9a-f]{3,6}\b/gi)].map((match) => match[0]);
      expect(hex).toEqual([hslToHex(MAIL_COLORS.primary)]);
      expect(mail.html).toContain(`bgcolor="${hslToHex(MAIL_COLORS.primary)}"`);
      expect(mail.html).toContain('hsl(');
      expect(mail.html).toContain(escapeHtml(URL_WITH_TOKEN));
      expect(mail.text).toContain(URL_WITH_TOKEN);
      expect(mail.text).not.toMatch(/<[a-z]/i);
    },
  );

  it('uses the HSL values of the light theme of the PWA', () => {
    const tokens = pwaTokens();
    expect(MAIL_COLORS).toEqual({
      page: tokens['surface-sunken'],
      card: tokens['surface-raised'],
      text: tokens['text'],
      muted: tokens['text-muted'],
      primary: tokens['primary'],
      onPrimary: tokens['primary-fg'],
      border: tokens['border'],
    });
  });

  it('converts an HSL token to the hex of the fallback', () => {
    expect(hslToHex('hsl(214, 70%, 26%)')).toBe('#143c71');
    expect(hslToHex('hsl(0, 0%, 100%)')).toBe('#ffffff');
    expect(() => hslToHex('red')).toThrow(/HSL/);
  });

  it('writes the texts in pt-BR', () => {
    expect(renderMail('register-confirm', DATA).text).toMatch(/Confirmar cadastro/);
    expect(renderMail('register-notice', { url: URL_WITH_TOKEN }).text).toMatch(
      /Alguém tentou criar uma nova conta/,
    );
    expect(renderMail('password-reset', { ...DATA, validForMinutes: 60 }).subject).toBe(
      'Redefina sua senha do PersonalLife',
    );
  });

  it('the confirmation says that the person chooses the password on the page, and its expiry', () => {
    const mail = renderMail('register-confirm', DATA);
    expect(mail.text).toMatch(/você escolhe a sua senha/);
    expect(mail.text).toMatch(/O link vale por 24 horas/);
    expect(mail.html).toMatch(/O link vale por 24 horas/);
  });

  it('P2-W21: the reset e-mail shows its real expiry', () => {
    expect(renderMail('password-reset', { ...DATA, validForMinutes: 60 }).text).toMatch(
      /O link vale por 1 hora e/,
    );
    expect(renderMail('password-reset', { ...DATA, validForMinutes: 30 }).text).toMatch(
      /O link vale por 30 minutos e/,
    );
  });

  it('refuses a confirmation or a reset e-mail without its expiry', () => {
    expect(() => renderMail('register-confirm', { url: URL_WITH_TOKEN })).toThrow(
      /validForMinutes/,
    );
    expect(() => renderMail('password-reset', { url: URL_WITH_TOKEN })).toThrow(/validForMinutes/);
  });

  it('formats the expiry in pt-BR', () => {
    expect(formatValidity(1440)).toBe('24 horas');
    expect(formatValidity(60)).toBe('1 hora');
    expect(formatValidity(90)).toBe('90 minutos');
    expect(formatValidity(1)).toBe('1 minuto');
  });

  it('escapes the link in the HTML', () => {
    const mail = renderMail('password-reset', {
      url: 'https://app.personallife.com.br/reset-password#token=a&b="x"',
      validForMinutes: 60,
    });
    expect(mail.html).not.toContain('"x"');
    expect(mail.html).toContain('&amp;b=');
  });

  it('refuses a link that is not http or https', () => {
    expect(() =>
      renderMail('password-reset', { url: 'javascript:alert(1)', validForMinutes: 60 }),
    ).toThrow(/http or https/);
  });
});

describe('renderMail: the urgent notice e-mails (notices plan, step 6)', () => {
  const NOTICE_DATA: MailTemplateData = {
    url: 'https://app.personallife.com.br/app/account/whatsapp',
    tenantName: 'Studio <Ana>',
    accountUrl: ACCOUNT_URL,
  };

  it.each(['notice-own-number-down', 'notice-quota-100'] as const)(
    '%s: a short subject, the tenant name, the app button, and the account link',
    (name) => {
      const mail = renderMail(name, NOTICE_DATA);
      expect(mail.subject.length).toBeLessThanOrEqual(60);
      expect(mail.subject).toMatch(/^Aviso urgente/);
      expect(mail.html).toContain('Studio &lt;Ana&gt;');
      expect(mail.html).not.toContain('Studio <Ana>');
      expect(mail.text).toContain('Studio <Ana>');
      expect(mail.html).toContain('href="https://app.personallife.com.br/app/account/whatsapp"');
      expect(mail.html).toContain(`href="${ACCOUNT_URL}"`);
      expect(mail.html).toMatch(/Avisos urgentes por e-mail/);
      expect(mail.text).toContain(ACCOUNT_URL);
      expect(mail.html).toContain('Abrir o PersonalLife');
    },
  );

  it('shows only the last 4 digits of the number, when the job gives them', () => {
    const without = renderMail('notice-own-number-down', NOTICE_DATA);
    expect(without.text).toMatch(/seu número do WhatsApp/);
    const withNumber = renderMail('notice-own-number-down', {
      ...NOTICE_DATA,
      numberLast4: '4321',
    });
    expect(withNumber.text).toMatch(/final 4321/);
    expect(() =>
      renderMail('notice-own-number-down', { ...NOTICE_DATA, numberLast4: '99876-4321' }),
    ).toThrow(/4 digits/);
  });

  it('refuses a notice e-mail without the tenant name or the account link', () => {
    expect(() =>
      renderMail('notice-quota-100', { url: NOTICE_DATA.url, accountUrl: ACCOUNT_URL }),
    ).toThrow(/tenantName/);
    expect(() =>
      renderMail('notice-quota-100', { url: NOTICE_DATA.url, tenantName: 'Studio Ana' }),
    ).toThrow(/accountUrl/);
    expect(() =>
      renderMail('notice-quota-100', { ...NOTICE_DATA, accountUrl: 'javascript:alert(1)' }),
    ).toThrow(/http or https/);
  });

  it('the auth e-mails have no account link', () => {
    expect(renderMail('password-reset', DATA).html).not.toContain(ACCOUNT_URL);
  });
});
