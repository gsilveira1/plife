import { ptBR, type Dictionary } from './pt-BR.ts';

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Dot-notation key of the dictionary, for example `auth.loginTitle`. */
export type TranslationKey = Leaves<Dictionary>;

export type Interpolation = Record<string, string | number>;

let dictionary: Dictionary = ptBR;

/** Replaces the active dictionary. Only pt-BR exists today; tests use this to inject a fixture. */
export function setDictionary(next: Dictionary): void {
  dictionary = next;
}

function lookup(key: string): string | undefined {
  let node: unknown = dictionary;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Translates a key with `{name}` interpolation. A missing key returns the key itself and logs a warning:
 * the UI must never fail because of a missing text, but the problem must be visible.
 */
export function t(key: TranslationKey, values?: Interpolation): string {
  const text = lookup(key);
  if (text === undefined) {
    console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    return value === undefined ? match : String(value);
  });
}

/** Translates an API error code. Unknown codes fall back to the generic message. */
export function tError(code: string | undefined, values?: Interpolation): string {
  if (code && lookup(`errors.${code}`) !== undefined)
    return t(`errors.${code}` as TranslationKey, values);
  return t('common.unknownError');
}

/** Formats a duration in seconds as a pt-BR human text, for the PIN lock timer. */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return t('link.timeSeconds', { seconds: rest });
  if (rest === 0) return t('link.timeMinutes', { minutes });
  return t('link.timeMinutesSeconds', { minutes, seconds: rest });
}
