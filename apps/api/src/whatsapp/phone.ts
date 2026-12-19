/**
 * Strips formatting characters from a stored Brazilian or international phone number and
 * normalizes 10- or 11-digit Brazilian numbers by prepending country code `55`. A number of this length that
 * starts with `55` has the area code 55 (Rio Grande do Sul), not the country code.
 */
export function normalizeBrazilPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return null;
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }
  return digits;
}

/**
 * Masks a phone number for logs and audit rows: keeps the first four digits (country + area code) and the
 * last two. A full phone number must never be logged. Numbers too short to mask safely become `***`.
 */
export function maskPhone(raw: string | null | undefined): string {
  const normalized = normalizeBrazilPhone(raw);
  if (!normalized || normalized.length < 8) return '***';
  return `${normalized.slice(0, 4)}${'*'.repeat(normalized.length - 6)}${normalized.slice(-2)}`;
}
