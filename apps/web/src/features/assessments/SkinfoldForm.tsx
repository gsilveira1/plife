import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ageAt,
  calculateSkinfold,
  DEFAULT_TARGET_FAT_PCT,
  SKINFOLD_FORMULA_VERSION,
  SKINFOLD_PROTOCOL,
} from '@personallife/assessments';
import type {
  Assessment,
  Client,
  CreateSkinfoldAssessmentRequest,
  Girths,
  SkinfoldFolds,
  SkinfoldResult,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t, tError, type TranslationKey } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { createSkinfold } from './api.ts';
import { dateInputToIso, formatNumber, parseDecimal, todayInputValue } from './format.ts';
import { useFocusFirstInvalid } from '../../components/focus.ts';

export const FOLD_KEYS = [
  'chest',
  'triceps',
  'midaxillary',
  'subscapular',
  'thigh',
  'suprailiac',
  'abdominal',
  'biceps',
  'supraspinale',
  'calf',
] as const satisfies readonly (keyof SkinfoldFolds)[];
export const PROTOCOL_FOLDS = FOLD_KEYS.slice(0, 7);
export const GIRTH_KEYS = [
  'armRelaxed',
  'armFlexed',
  'forearm',
  'chest',
  'waist',
  'hip',
  'thigh',
  'calf',
] as const satisfies readonly (keyof Girths)[];

type FoldKey = (typeof FOLD_KEYS)[number];
type GirthKey = (typeof GIRTH_KEYS)[number];
type Texts = Record<string, string>;

export interface SkinfoldFormProps {
  container: Container;
  client: Pick<Client, 'id' | 'sex' | 'birthDate'>;
  onCreated: (assessment: Assessment) => void;
}

const RESULT_ROWS: { key: keyof SkinfoldResult; label: TranslationKey; decimals: 2 | 4 }[] = [
  { key: 'sumFoldsMm', label: 'assessments.skinfold.sumFoldsMm', decimals: 2 },
  { key: 'bodyDensity', label: 'assessments.skinfold.bodyDensity', decimals: 4 },
  { key: 'fatPct', label: 'assessments.skinfold.fatPct', decimals: 2 },
  { key: 'fatMassKg', label: 'assessments.skinfold.fatMassKg', decimals: 2 },
  { key: 'leanMassKg', label: 'assessments.skinfold.leanMassKg', decimals: 2 },
  { key: 'idealWeightKg', label: 'assessments.skinfold.idealWeightKg', decimals: 2 },
];

function numbersOf<K extends string>(keys: readonly K[], texts: Texts): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const value = parseDecimal(texts[key] ?? '');
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Results table shared by the live preview and the detail page. */
export function SkinfoldResults({ result, title }: { result: SkinfoldResult; title: string }) {
  return (
    <section
      aria-labelledby="skinfold-results-title"
      className="rounded-card border border-border bg-surface-raised p-4"
    >
      <h2 id="skinfold-results-title" className="text-lg font-semibold text-text">
        {title}
      </h2>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm" data-testid="skinfold-results">
        {RESULT_ROWS.map((row) => (
          <div key={row.key} className="contents">
            <dt className="text-text-muted">{t(row.label)}</dt>
            <dd className="font-semibold text-text" data-result={row.key}>
              {formatNumber(result[row.key] as number, row.decimals)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-text-muted">
        {t('assessments.skinfold.protocol', {
          protocol: result.protocol,
          version: result.formulaVersion,
        })}
      </p>
    </section>
  );
}

/** Skinfold form (RN31): 10 folds, 8 girths, live preview with `calculateSkinfold` while the trainer types. */
export function SkinfoldForm({ container, client, onCreated }: SkinfoldFormProps) {
  const sex = client.sex;
  const [performedAt, setPerformedAt] = useState(todayInputValue());
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [ageText, setAgeText] = useState('');
  const [targetFat, setTargetFat] = useState(sex ? String(DEFAULT_TARGET_FAT_PCT[sex]) : '');
  const [folds, setFolds] = useState<Texts>({});
  const [girths, setGirths] = useState<Texts>({});
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const formRef = useFocusFirstInvalid(fieldErrors);
  const idempotencyKey = useRef(crypto.randomUUID());

  const ageFromBirthDate = useMemo(
    () => (client.birthDate ? ageAt(client.birthDate, dateInputToIso(performedAt)) : null),
    [client.birthDate, performedAt],
  );
  const ageYears = ageFromBirthDate ?? parseDecimal(ageText);

  const preview = useMemo<SkinfoldResult | null>(() => {
    if (!sex) return null;
    const height = parseDecimal(heightCm);
    const weight = parseDecimal(weightKg);
    const foldValues = numbersOf(FOLD_KEYS, folds);
    if (height === undefined || weight === undefined || ageYears === undefined) return null;
    if (PROTOCOL_FOLDS.some((key) => foldValues[key] === undefined)) return null;
    try {
      return calculateSkinfold({
        sex,
        ageYears,
        heightCm: height,
        weightKg: weight,
        targetFatPct: parseDecimal(targetFat),
        folds: foldValues as SkinfoldFolds,
      });
    } catch {
      // Out-of-range values: the preview stays empty until the input is valid; the API validates on submit.
      return null;
    }
  }, [sex, heightCm, weightKg, ageYears, folds, targetFat]);

  const setFold = (key: FoldKey, value: string) => setFolds((prev) => ({ ...prev, [key]: value }));
  const setGirth = (key: GirthKey, value: string) =>
    setGirths((prev) => ({ ...prev, [key]: value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!sex || submitting) return;
    setError(null);
    setFieldErrors({});
    const body: CreateSkinfoldAssessmentRequest = {
      performedAt: dateInputToIso(performedAt),
      ...(ageFromBirthDate === null && ageYears !== undefined ? { ageYears } : {}),
      heightCm: parseDecimal(heightCm) ?? 0,
      weightKg: parseDecimal(weightKg) ?? 0,
      ...(parseDecimal(targetFat) !== undefined ? { targetFatPct: parseDecimal(targetFat) } : {}),
      folds: numbersOf(FOLD_KEYS, folds) as SkinfoldFolds,
      girths: numbersOf(GIRTH_KEYS, girths),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    setSubmitting(true);
    try {
      const created = await createSkinfold(container.http, client.id, body, idempotencyKey.current);
      container.uiStore.getState().pushToast(t('assessments.saved'), 'success');
      onCreated(created);
    } catch (caught) {
      container.telemetry.trackError(caught, { component: 'SkinfoldForm' });
      if (isHttpError(caught)) {
        setError(tError(caught.code));
        const byField: Record<string, string> = {};
        for (const issue of caught.problem.errors ?? []) byField[issue.path] = issue.message;
        setFieldErrors(byField);
      } else {
        setError(t('common.networkError'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const numberField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    extra: { required?: boolean; hint?: string; error?: string; name?: string } = {},
  ) => (
    <Input
      label={label}
      name={extra.name}
      type="number"
      inputMode="decimal"
      step="0.1"
      min="0"
      value={value}
      required={extra.required}
      hint={extra.hint}
      error={extra.error}
      onChange={(event) => onChange(event.target.value)}
    />
  );

  return (
    <form
      ref={formRef}
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-6"
      noValidate
    >
      {!sex && (
        <p role="alert" className="rounded-card bg-warning p-3 text-sm text-warning-fg">
          {t('assessments.skinfold.sexMissing')}
        </p>
      )}
      {sex && (
        <p className="text-sm text-text-muted">
          {t('assessments.skinfold.sexLabel', { sex: t(`assessments.skinfold.sex.${sex}`) })}
        </p>
      )}
      <fieldset className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <legend className="mb-2 text-base font-semibold text-text">
          {t('assessments.skinfold.measures')}
        </legend>
        <Input
          label={t('assessments.performedAt')}
          type="date"
          name="performedAt"
          required
          value={performedAt}
          onChange={(event) => setPerformedAt(event.target.value)}
        />
        {numberField(t('assessments.skinfold.heightCm'), heightCm, setHeightCm, {
          required: true,
          name: 'heightCm',
          error: fieldErrors['heightCm'],
        })}
        {numberField(t('assessments.skinfold.weightKg'), weightKg, setWeightKg, {
          required: true,
          name: 'weightKg',
          error: fieldErrors['weightKg'],
        })}
        {ageFromBirthDate === null ? (
          numberField(t('assessments.skinfold.ageYears'), ageText, setAgeText, {
            required: true,
            name: 'ageYears',
            error: fieldErrors['ageYears'],
          })
        ) : (
          <p className="self-end text-sm text-text-muted">
            {t('assessments.skinfold.ageFromBirthDate', { age: ageFromBirthDate })}
          </p>
        )}
        {numberField(t('assessments.skinfold.targetFatPct'), targetFat, setTargetFat, {
          name: 'targetFatPct',
          hint: t('assessments.skinfold.targetFatHint'),
          error: fieldErrors['targetFatPct'],
        })}
      </fieldset>
      <fieldset className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <legend className="mb-2 text-base font-semibold text-text">
          {t('assessments.skinfold.folds')}
        </legend>
        {FOLD_KEYS.map((key) => (
          <div key={key}>
            {numberField(
              t(`assessments.skinfold.fold.${key}`),
              folds[key] ?? '',
              (value) => setFold(key, value),
              {
                required: PROTOCOL_FOLDS.includes(key),
                name: `folds.${key}`,
                error: fieldErrors[`folds.${key}`],
              },
            )}
          </div>
        ))}
      </fieldset>
      <fieldset className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <legend className="mb-2 text-base font-semibold text-text">
          {t('assessments.skinfold.girths')}
        </legend>
        {GIRTH_KEYS.map((key) => (
          <div key={key}>
            {numberField(
              t(`assessments.skinfold.girth.${key}`),
              girths[key] ?? '',
              (value) => setGirth(key, value),
              { name: `girths.${key}`, error: fieldErrors[`girths.${key}`] },
            )}
          </div>
        ))}
      </fieldset>
      <Input
        label={t('assessments.notes')}
        name="notes"
        value={notes}
        maxLength={2000}
        onChange={(event) => setNotes(event.target.value)}
      />
      {preview ? (
        <SkinfoldResults result={preview} title={t('assessments.skinfold.preview')} />
      ) : (
        <p className="text-sm text-text-muted">{t('assessments.skinfold.previewHint')}</p>
      )}
      {error && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        disabled={!sex || !preview}
        loading={submitting}
        loadingLabel={t('assessments.skinfold.submitting')}
      >
        {t('assessments.skinfold.submit')}
      </Button>
      <p className="sr-only">
        {t('assessments.skinfold.protocol', {
          protocol: SKINFOLD_PROTOCOL,
          version: SKINFOLD_FORMULA_VERSION,
        })}
      </p>
    </form>
  );
}
