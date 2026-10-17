import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  POSTURE_CHECKLIST,
  PostureView,
  type Assessment,
  type CreatePostureAssessmentRequest,
  type PostureDeviation,
  type PostureFinding,
  type PostureSeverity,
} from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { createPosture } from './api.ts';
import { dateInputToIso, todayInputValue } from './format.ts';
import { UploadError, uploadImage } from './upload.ts';

export const POSTURE_VIEWS = PostureView.options;
const SEVERITIES: PostureSeverity[] = ['MILD', 'MODERATE', 'SEVERE'];

interface FindingState {
  severity: PostureSeverity;
  note: string;
}

type Findings = Record<PostureView, Partial<Record<PostureDeviation, FindingState>>>;

interface PhotoState {
  status: 'idle' | 'uploading' | 'done' | 'error';
  percent: number;
  key?: string;
  fileName?: string;
  message?: string;
}

type Photos = Record<PostureView, PhotoState>;

export interface PostureFormProps {
  container: Container;
  clientId: string;
  onCreated: (assessment: Assessment) => void;
  /** Test seam for the XHR of the upload. */
  xhr?: () => XMLHttpRequest;
}

function emptyFindings(): Findings {
  return { ANTERIOR: {}, POSTERIOR: {}, LATERAL_R: {}, LATERAL_L: {} };
}

function emptyPhotos(): Photos {
  const idle = (): PhotoState => ({ status: 'idle', percent: 0 });
  return { ANTERIOR: idle(), POSTERIOR: idle(), LATERAL_R: idle(), LATERAL_L: idle() };
}

/** Flattens the per-view state to the contract list. Exported for the tests. */
export function toFindings(state: Findings): PostureFinding[] {
  const out: PostureFinding[] = [];
  for (const view of POSTURE_VIEWS) {
    for (const deviation of POSTURE_CHECKLIST[view]) {
      const finding = state[view][deviation];
      if (!finding) continue;
      out.push({
        view,
        deviation,
        severity: finding.severity,
        ...(finding.note.trim() ? { note: finding.note.trim() } : {}),
      });
    }
  }
  return out;
}

/** Posture form (RN33): four views as tabs, the checklist of section 8.5 for each view, one photo for each view. */
export function PostureForm({ container, clientId, onCreated, xhr }: PostureFormProps) {
  const [view, setView] = useState<PostureView>('ANTERIOR');
  const [performedAt, setPerformedAt] = useState(todayInputValue());
  const [findings, setFindings] = useState<Findings>(emptyFindings);
  const [photos, setPhotos] = useState<Photos>(emptyPhotos);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(crypto.randomUUID());

  const uploading = POSTURE_VIEWS.some((v) => photos[v].status === 'uploading');

  const toggle = (deviation: PostureDeviation, checked: boolean) =>
    setFindings((prev) => {
      const next = { ...prev[view] };
      if (checked) next[deviation] = { severity: 'MILD', note: '' };
      else delete next[deviation];
      return { ...prev, [view]: next };
    });

  const update = (deviation: PostureDeviation, patch: Partial<FindingState>) =>
    setFindings((prev) => ({
      ...prev,
      [view]: { ...prev[view], [deviation]: { ...prev[view][deviation]!, ...patch } },
    }));

  const setPhoto = (target: PostureView, patch: Partial<PhotoState>) =>
    setPhotos((prev) => ({ ...prev, [target]: { ...prev[target], ...patch } }));

  async function onFile(target: PostureView, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhoto(target, { status: 'uploading', percent: 0, fileName: file.name, message: undefined });
    try {
      const key = await uploadImage(container.http, file, {
        purpose: 'POSTURE_PHOTO',
        onProgress: (percent) => setPhoto(target, { percent }),
        xhr,
      });
      setPhoto(target, { status: 'done', percent: 100, key });
    } catch (caught) {
      container.telemetry.trackError(caught, { component: 'PostureForm.upload' });
      const message =
        caught instanceof UploadError && caught.reason === 'type'
          ? t('assessments.posture.photoType')
          : caught instanceof UploadError && caught.reason === 'size'
            ? t('assessments.posture.photoTooLarge')
            : isHttpError(caught)
              ? tError(caught.code)
              : t('assessments.posture.photoFailed');
      setPhoto(target, { status: 'error', percent: 0, key: undefined, message });
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting || uploading) return;
    setError(null);
    const body: CreatePostureAssessmentRequest = {
      performedAt: dateInputToIso(performedAt),
      findings: toFindings(findings),
      photoKeys: POSTURE_VIEWS.map((v) => photos[v].key).filter((k): k is string => Boolean(k)),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    setSubmitting(true);
    try {
      const created = await createPosture(container.http, clientId, body, idempotencyKey.current);
      container.uiStore.getState().pushToast(t('assessments.saved'), 'success');
      onCreated(created);
    } catch (caught) {
      container.telemetry.trackError(caught, { component: 'PostureForm' });
      setError(isHttpError(caught) ? tError(caught.code) : t('common.networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  const photo = photos[view];
  const viewLabel = t(`assessments.posture.view.${view}`);

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-6" noValidate>
      <Input
        label={t('assessments.performedAt')}
        type="date"
        name="performedAt"
        required
        value={performedAt}
        onChange={(event) => setPerformedAt(event.target.value)}
        className="max-w-xs"
      />
      <div
        role="tablist"
        aria-label={t('assessments.posture.views')}
        className="flex flex-wrap gap-2"
      >
        {POSTURE_VIEWS.map((v) => {
          const count = Object.keys(findings[v]).length;
          return (
            <button
              key={v}
              type="button"
              role="tab"
              id={`posture-tab-${v}`}
              aria-selected={v === view}
              aria-controls={`posture-panel-${v}`}
              onClick={() => setView(v)}
              className={`min-h-11 rounded-card border px-3 text-sm font-medium ${
                v === view
                  ? 'border-primary bg-primary text-primary-fg'
                  : 'border-border bg-surface-raised text-text'
              }`}
            >
              {t(`assessments.posture.view.${v}`)}
              {count > 0 ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>
      <section
        role="tabpanel"
        id={`posture-panel-${view}`}
        aria-labelledby={`posture-tab-${view}`}
        className="flex flex-col gap-4"
      >
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-base font-semibold text-text">
            {t('assessments.posture.checklist')}
          </legend>
          {POSTURE_CHECKLIST[view].map((deviation) => {
            const label = t(`assessments.posture.deviation.${deviation}`);
            const finding = findings[view][deviation];
            const id = `finding-${view}-${deviation}`;
            return (
              <div
                key={deviation}
                className="rounded-card border border-border bg-surface-raised p-3"
              >
                <label htmlFor={id} className="flex min-h-11 items-center gap-3 text-text">
                  <input
                    id={id}
                    type="checkbox"
                    className="size-5"
                    checked={Boolean(finding)}
                    onChange={(event) => toggle(deviation, event.target.checked)}
                  />
                  {label}
                </label>
                {finding && (
                  <div className="mt-2 grid gap-3 md:grid-cols-[180px_1fr]">
                    <label className="flex flex-col gap-1 text-sm text-text">
                      {t('assessments.posture.severity')}
                      <select
                        aria-label={t('assessments.posture.severityOf', { deviation: label })}
                        value={finding.severity}
                        onChange={(event) =>
                          update(deviation, { severity: event.target.value as PostureSeverity })
                        }
                        className="min-h-11 rounded-card border border-border bg-surface-raised px-2"
                      >
                        {SEVERITIES.map((severity) => (
                          <option key={severity} value={severity}>
                            {t(`assessments.posture.severityValue.${severity}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Input
                      label={t('assessments.posture.noteOf', { deviation: label })}
                      value={finding.note}
                      maxLength={500}
                      onChange={(event) => update(deviation, { note: event.target.value })}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
        <div className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-3">
          <label htmlFor={`photo-${view}`} className="text-sm font-medium text-text">
            {t('assessments.posture.photo', { view: viewLabel })}
          </label>
          <input
            id={`photo-${view}`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={photo.status === 'uploading'}
            onChange={(event) => void onFile(view, event)}
            className="text-sm"
          />
          {photo.status === 'uploading' && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={photo.percent}
              aria-label={t('assessments.posture.photo', { view: viewLabel })}
              className="h-2 w-full overflow-hidden rounded-full bg-surface-sunken"
            >
              <div className="h-full bg-primary" style={{ width: `${photo.percent}%` }} />
            </div>
          )}
          {photo.status === 'uploading' && (
            <p className="text-sm text-text-muted" aria-live="polite">
              {t('assessments.posture.photoUploading', { percent: photo.percent })}
            </p>
          )}
          {photo.status === 'done' && (
            <p
              className="flex items-center justify-between text-sm text-success-soft-fg"
              aria-live="polite"
            >
              <span>
                {t('assessments.posture.photoDone')}
                {photo.fileName ? ` (${photo.fileName})` : ''}
              </span>
              <Button
                variant="ghost"
                onClick={() =>
                  setPhoto(view, {
                    status: 'idle',
                    percent: 0,
                    key: undefined,
                    fileName: undefined,
                  })
                }
              >
                {t('assessments.posture.photoRemove')}
              </Button>
            </p>
          )}
          {photo.status === 'error' && (
            <p role="alert" className="text-sm text-danger">
              {photo.message}
            </p>
          )}
        </div>
      </section>
      <Input
        label={t('assessments.notes')}
        name="notes"
        value={notes}
        maxLength={2000}
        onChange={(event) => setNotes(event.target.value)}
      />
      {error && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
      {uploading && (
        <p className="text-sm text-text-muted">{t('assessments.posture.waitUploads')}</p>
      )}
      <Button
        type="submit"
        size="lg"
        disabled={uploading}
        loading={submitting}
        loadingLabel={t('assessments.posture.submitting')}
      >
        {t('assessments.posture.submit')}
      </Button>
    </form>
  );
}
