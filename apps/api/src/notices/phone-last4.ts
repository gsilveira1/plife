/**
 * Notices plan, step 6: a notice e-mail shows only the last 4 digits of a phone number, never the full
 * number. Returns `null` when the value has fewer than 4 digits.
 */
export function lastFourDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}
