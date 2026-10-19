/**
 * The pt-BR templates of the auth e-mails (section 16.4). The HTML uses a `<table>` layout, inline CSS, and
 * closed tags (CLAUDE.md 1.A), so that the spam filters and the old e-mail clients show it correctly.
 * Each e-mail also has a text version. The colors are the HSL tokens of the PWA (WCAG contrast). The button
 * also has a `bgcolor` hex fallback, because some versions of Outlook ignore an HSL background.
 */
export const MAIL_TEMPLATES = ['password-reset', 'register-confirm', 'register-notice'] as const;
export type MailTemplate = (typeof MAIL_TEMPLATES)[number];

/**
 * The values of a template. `url` is the link of the e-mail. `validForMinutes` is the time that the link
 * works (the confirmation and the reset e-mails). The e-mails carry no other user data.
 */
export interface MailTemplateData {
  url: string;
  validForMinutes?: number;
}

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

/**
 * The HSL values of the light theme of the PWA (`apps/web/src/styles/tokens.css`). The spec compares them
 * with the tokens, so that the two stay the same.
 */
export const MAIL_COLORS = {
  page: 'hsl(220, 18%, 94%)',
  card: 'hsl(220, 20%, 100%)',
  text: 'hsl(220, 25%, 12%)',
  muted: 'hsl(220, 10%, 40%)',
  primary: 'hsl(214, 70%, 26%)',
  onPrimary: 'hsl(214, 20%, 99%)',
  border: 'hsl(220, 14%, 84%)',
} as const;

/** The hex value of an `hsl(h, s%, l%)` token, for the `bgcolor` fallback of the button (Outlook). */
export function hslToHex(hsl: string): string {
  const match = /^hsl\((\d+), (\d+)%, (\d+)%\)$/.exec(hsl);
  if (!match) throw new Error(`Not an HSL token: ${hsl}`);
  const h = Number(match[1]);
  const s = Number(match[2]) / 100;
  const l = Number(match[3]) / 100;
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number): string => {
    const k = (n + h / 30) % 12;
    const value = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

const BUTTON_FALLBACK = hslToHex(MAIL_COLORS.primary);

/** The time of a link in pt-BR: whole hours as hours, other values as minutes. */
export function formatValidity(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hora' : `${hours} horas`;
  }
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
}

interface TemplateText {
  subject: string;
  heading: string;
  paragraphs: string[];
  action: string;
  /** The text after the button: what to do when the person did not ask for the e-mail. */
  footer: string;
}

function validityOf(template: MailTemplate, data: MailTemplateData): string {
  if (data.validForMinutes === undefined) {
    throw new Error(`The template ${template} needs validForMinutes`);
  }
  return formatValidity(data.validForMinutes);
}

const TEXTS: Record<MailTemplate, (data: MailTemplateData) => TemplateText> = {
  'password-reset': (data) => ({
    subject: 'Redefina sua senha do PersonalLife',
    heading: 'Redefinição de senha',
    paragraphs: [
      'Recebemos um pedido para redefinir a senha da sua conta no PersonalLife.',
      'Clique no botão abaixo para escolher uma nova senha.',
      `O link vale por ${validityOf('password-reset', data)} e só pode ser usado uma vez. Um novo pedido de redefinição invalida este link.`,
    ],
    action: 'Redefinir senha',
    footer:
      'Se você não pediu a redefinição, ignore este e-mail. Sua senha atual continua a mesma.',
  }),
  'register-confirm': (data) => ({
    subject: 'Confirme seu cadastro no PersonalLife',
    heading: 'Confirme seu e-mail',
    paragraphs: [
      'Falta pouco para criar sua conta de treinador no PersonalLife.',
      'Clique no botão abaixo para confirmar seu e-mail. Na página que abrir, você escolhe a sua senha e entra na sua área.',
      `O link vale por ${validityOf('register-confirm', data)} e só pode ser usado uma vez.`,
    ],
    action: 'Confirmar cadastro',
    footer: 'Se você não fez este cadastro, ignore este e-mail. Nenhuma conta será criada.',
  }),
  'register-notice': () => ({
    subject: 'Tentativa de cadastro com o seu e-mail no PersonalLife',
    heading: 'Você já tem uma conta',
    paragraphs: [
      'Alguém tentou criar uma nova conta no PersonalLife com este e-mail. Como você já tem uma conta, nenhuma conta nova foi criada.',
      'Se foi você e não lembra a senha, use o botão abaixo para pedir a redefinição.',
    ],
    action: 'Redefinir senha',
    footer: 'Se não foi você, ignore este e-mail. Sua conta e sua senha continuam as mesmas.',
  }),
};

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

/** Accepts only an absolute http(s) URL, so that a template never carries a `javascript:` link. */
function safeUrl(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('The link of an e-mail must use http or https');
  }
  return parsed.toString();
}

function htmlOf(text: TemplateText, url: string): string {
  const href = escapeHtml(url);
  const paragraphs = text.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px 0;font-size:16px;line-height:24px;color:${MAIL_COLORS.text};">${escapeHtml(paragraph)}</p>`,
    )
    .join('');
  return [
    '<!DOCTYPE html>',
    '<html lang="pt-BR">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<title>${escapeHtml(text.subject)}</title>`,
    '</head>',
    `<body style="margin:0;padding:0;background-color:${MAIL_COLORS.page};">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${MAIL_COLORS.page};">`,
    '<tr>',
    '<td align="center" style="padding:24px 16px;">',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:${MAIL_COLORS.card};border:1px solid ${MAIL_COLORS.border};border-radius:8px;">`,
    '<tr>',
    `<td style="padding:24px 24px 8px 24px;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;color:${MAIL_COLORS.primary};">PersonalLife</td>`,
    '</tr>',
    '<tr>',
    '<td style="padding:8px 24px 0 24px;font-family:Arial,Helvetica,sans-serif;">',
    `<h1 style="margin:0 0 16px 0;font-size:22px;line-height:28px;color:${MAIL_COLORS.text};">${escapeHtml(text.heading)}</h1>`,
    paragraphs,
    '</td>',
    '</tr>',
    '<tr>',
    '<td align="left" style="padding:8px 24px 24px 24px;font-family:Arial,Helvetica,sans-serif;">',
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0">',
    '<tr>',
    `<td bgcolor="${BUTTON_FALLBACK}" style="border-radius:6px;background-color:${MAIL_COLORS.primary};">`,
    `<a href="${href}" style="display:inline-block;padding:12px 24px;font-size:16px;font-weight:bold;color:${MAIL_COLORS.onPrimary};text-decoration:none;border-radius:6px;">${escapeHtml(text.action)}</a>`,
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '<tr>',
    `<td style="padding:0 24px 24px 24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;color:${MAIL_COLORS.muted};">`,
    `<p style="margin:0 0 12px 0;">Se o botão não funcionar, copie e cole este endereço no navegador:</p>`,
    `<p style="margin:0 0 12px 0;word-break:break-all;"><a href="${href}" style="color:${MAIL_COLORS.primary};">${href}</a></p>`,
    `<p style="margin:0;">${escapeHtml(text.footer)}</p>`,
    '</td>',
    '</tr>',
    '</table>',
    '</td>',
    '</tr>',
    '</table>',
    '</body>',
    '</html>',
  ].join('\n');
}

function textOf(text: TemplateText, url: string): string {
  return [
    text.heading,
    '',
    ...text.paragraphs.flatMap((paragraph) => [paragraph, '']),
    `${text.action}: ${url}`,
    '',
    text.footer,
    '',
    'PersonalLife',
  ].join('\n');
}

/** Renders one auth e-mail (subject, HTML, and text). */
export function renderMail(template: MailTemplate, data: MailTemplateData): RenderedMail {
  const text = TEXTS[template](data);
  const url = safeUrl(data.url);
  return { subject: text.subject, html: htmlOf(text, url), text: textOf(text, url) };
}
