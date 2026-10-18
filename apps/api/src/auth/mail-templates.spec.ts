import { describe, expect, it } from 'vitest';
import { MAIL_TEMPLATES, escapeHtml, renderMail } from './mail-templates';

const URL_WITH_TOKEN = 'https://app.personallife.com.br/confirm-registration?token=abc_DEF-123';

/** Counts the opening and the closing tags of `tag`. */
function tagBalance(html: string, tag: string): { open: number; close: number } {
  const open = (html.match(new RegExp(`<${tag}[\\s>]`, 'g')) ?? []).length;
  const close = (html.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
  return { open, close };
}

describe('renderMail (section 16.4, CLAUDE.md 1.A)', () => {
  it.each(MAIL_TEMPLATES)(
    '%s: table layout, inline CSS, closed tags, and a text version',
    (name) => {
      const mail = renderMail(name, { url: URL_WITH_TOKEN });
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
      // Colors are HSL tokens.
      expect(mail.html).not.toMatch(/#[0-9a-f]{3,6}\b/i);
      expect(mail.html).toContain('hsl(');
      expect(mail.html).toContain(escapeHtml(URL_WITH_TOKEN));
      expect(mail.text).toContain(URL_WITH_TOKEN);
      expect(mail.text).not.toMatch(/<[a-z]/i);
    },
  );

  it('writes the texts in pt-BR', () => {
    expect(renderMail('register-confirm', { url: URL_WITH_TOKEN }).text).toMatch(
      /Confirmar cadastro/,
    );
    expect(renderMail('register-notice', { url: URL_WITH_TOKEN }).text).toMatch(
      /Alguém tentou criar uma nova conta/,
    );
    expect(renderMail('password-reset', { url: URL_WITH_TOKEN }).subject).toBe(
      'Redefina sua senha do PersonalLife',
    );
  });

  it('escapes the link in the HTML', () => {
    const mail = renderMail('password-reset', {
      url: 'https://app.personallife.com.br/reset-password?token=a&b="x"',
    });
    expect(mail.html).not.toContain('"x"');
    expect(mail.html).toContain('&amp;b=');
  });

  it('refuses a link that is not http or https', () => {
    expect(() => renderMail('password-reset', { url: 'javascript:alert(1)' })).toThrow(
      /http or https/,
    );
  });
});
