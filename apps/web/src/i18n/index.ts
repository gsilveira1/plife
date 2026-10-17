/**
 * Typed translation function. The keys come from the full pt-BR `Dictionary`, but an island loads
 * only the texts that it needs: `core` is always active, and `registerMessages` adds the parts of the
 * island at boot (finding A3). The client page does not load the trainer texts.
 */
import { core } from './core.ts';
import type { Dictionary } from './pt-BR.ts';

export type { Dictionary };

/** A part of the dictionary, for example one namespace or a part of one namespace. */
export type Messages = DeepPartial<Dictionary>;

type DeepPartial<T> = {
  readonly [K in keyof T]?: T[K] extends string ? T[K] : DeepPartial<T[K]>;
};

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Dot-notation key of the dictionary, for example `auth.loginTitle`. */
export type TranslationKey = Leaves<Dictionary>;

export type Interpolation = Record<string, string | number>;

let dictionary: Messages = core;

/** Replaces the active dictionary. Only pt-BR exists today; tests use this to inject a fixture. */
export function setDictionary(next: Dictionary): void {
  dictionary = next;
}

/** Deep merge of two parts. Texts of `part` replace texts of `base` with the same key. */
export function mergeMessages(base: Messages, part: Messages): Messages {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(part)) {
    const current = out[key];
    out[key] =
      value !== null && typeof value === 'object' && current !== null && typeof current === 'object'
        ? mergeMessages(current as Messages, value as Messages)
        : value;
  }
  return out as Messages;
}

/** Adds parts of the dictionary to the active texts. Each island calls it once at boot. */
export function registerMessages(...parts: readonly Messages[]): void {
  for (const part of parts) dictionary = mergeMessages(dictionary, part);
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
