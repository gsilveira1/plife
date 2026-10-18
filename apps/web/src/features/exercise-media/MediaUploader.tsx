import {
  MAX_MEDIA_PER_EXERCISE,
  MEDIA_CAPTION_MAX_LENGTH,
  MEDIA_LIMITS,
  parseYoutubeId,
} from '@personallife/contracts';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import { isMediaDisabled } from './labels.ts';
import { MediaDisabledNotice } from './MediaDisabledNotice.tsx';
import { checkMediaFile, readVideoDuration } from './upload.ts';

const MIB = 1024 * 1024;

export interface MediaUploaderProps {
  /** The number of items in the owner list (RN36: 6 at most). */
  count: number;
  /** Uploads one checked file. Rejects with the error of the API or of the storage. */
  onUpload: (file: File, caption: string, onProgress: (percent: number) => void) => Promise<void>;
  onYoutube: (url: string, caption: string) => Promise<void>;
  /** Gives the pt-BR text of a failed call. */
  errorText: (error: unknown) => string;
  probeDuration?: (file: File) => Promise<number | null>;
}

interface Progress {
  name: string;
  percent: number;
}

/**
 * Upload part of the media manager: drag and drop or the file picker, the optional caption, the RN42
 * rights checkbox, and a YouTube link. The client checks (RN36, RN40) run before the upload.
 */
export function MediaUploader({
  count,
  onUpload,
  onYoutube,
  errorText,
  probeDuration = readVideoDuration,
}: MediaUploaderProps) {
  const fileId = useId();
  const rightsId = useId();
  const rightsRef = useRef<HTMLInputElement>(null);
  const youtubeRef = useRef<HTMLInputElement>(null);
  const [rights, setRights] = useState(false);
  /** R-W9: the control that gets the focus after its error renders (a counter makes each request new). */
  const [focusRequest, setFocusRequest] = useState<{ target: 'rights' | 'youtube'; n: number }>({
    target: 'rights',
    n: 0,
  });
  /** R-W9: a file picked before the rights checkbox. The check of the box sends it. */
  const [waitingFile, setWaitingFile] = useState<File | null>(null);
  const [rightsError, setRightsError] = useState(false);
  const [caption, setCaption] = useState('');
  const [youtube, setYoutube] = useState('');
  const [youtubeError, setYoutubeError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  /** Patch 2: the API answered 503 MEDIA_DISABLED (the media is off in this environment). */
  const [mediaOff, setMediaOff] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const full = count >= MAX_MEDIA_PER_EXERCISE;
  const locked = busy || full || mediaOff;

  useEffect(() => {
    if (focusRequest.n === 0) return;
    (focusRequest.target === 'rights' ? rightsRef : youtubeRef).current?.focus();
  }, [focusRequest]);

  const focusAfterRender = (target: 'rights' | 'youtube') =>
    setFocusRequest((current) => ({ target, n: current.n + 1 }));

  /** Patch 2: MEDIA_DISABLED is not an error of the user. The uploader shows a notice and locks itself. */
  const fail = (failure: unknown) => {
    if (isMediaDisabled(failure)) setMediaOff(true);
    else setError(errorText(failure));
  };

  /** RN42: nothing goes out before the rights checkbox. */
  const rightsConfirmed = (confirmed: boolean): boolean => {
    if (confirmed) return true;
    setRightsError(true);
    focusAfterRender('rights');
    return false;
  };

  const send = async (file: File, confirmed = rights) => {
    setError(null);
    if (!rightsConfirmed(confirmed)) {
      setWaitingFile(file);
      return;
    }
    setWaitingFile(null);
    const problem = await checkMediaFile(file, count, probeDuration);
    if (problem) {
      setError(t(problem.key, problem.values));
      return;
    }
    setBusy(true);
    setProgress({ name: file.name, percent: 0 });
    try {
      await onUpload(file, caption, (percent) => setProgress({ name: file.name, percent }));
      setCaption('');
    } catch (failure) {
      fail(failure);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void send(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && !locked) void send(file);
  };

  const addYoutube = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (parseYoutubeId(youtube) === null) {
      setYoutubeError(t('media.youtubeInvalid'));
      focusAfterRender('youtube');
      return;
    }
    setYoutubeError(undefined);
    if (full) {
      setError(t('media.errorLimit', { max: MAX_MEDIA_PER_EXERCISE }));
      return;
    }
    if (!rightsConfirmed(rights)) return;
    setBusy(true);
    try {
      await onYoutube(youtube.trim(), caption);
      setYoutube('');
      setCaption('');
    } catch (failure) {
      fail(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {mediaOff && <MediaDisabledNotice />}
      {error && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <div className="flex items-start gap-2">
          <input
            ref={rightsRef}
            id={rightsId}
            type="checkbox"
            checked={rights}
            aria-invalid={rightsError || undefined}
            aria-describedby={rightsError ? `${rightsId}-error` : undefined}
            onChange={(event) => {
              setRights(event.target.checked);
              if (!event.target.checked) return;
              setRightsError(false);
              if (waitingFile && !locked) void send(waitingFile, true);
            }}
            className="mt-0.5 size-5 shrink-0 accent-primary"
          />
          <label htmlFor={rightsId} className="text-sm text-text">
            {t('media.rights')}
          </label>
        </div>
        {rightsError && (
          <p id={`${rightsId}-error`} className="text-sm text-danger">
            {t('media.rightsRequired')}
          </p>
        )}
        {waitingFile && !rights && (
          <p className="text-sm text-text-muted">
            {t('media.fileWaitsForRights', { name: waitingFile.name })}
          </p>
        )}
      </div>
      <Input
        label={t('media.caption')}
        hint={t('media.captionHint')}
        value={caption}
        maxLength={MEDIA_CAPTION_MAX_LENGTH}
        onChange={(event) => setCaption(event.target.value)}
      />
      <div
        data-dropzone
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center gap-2 rounded-card border-2 border-dashed p-4 text-center',
          dragging ? 'border-primary bg-primary-soft' : 'border-border-strong',
        )}
      >
        <p className="text-sm font-medium text-text">{t('media.dropzone')}</p>
        <p className="text-xs text-text-muted">
          {t('media.dropzoneHint', {
            imageMb: MEDIA_LIMITS.image.maxBytes / MIB,
            videoMb: MEDIA_LIMITS.video.maxBytes / MIB,
            videoSeconds: MEDIA_LIMITS.video.maxDurationSec,
          })}
        </p>
        {/* R-W13 (WCAG 1.2.1): a video has no sound; the caption or the steps are its text alternative. */}
        <p className="text-xs text-text-muted">{t('media.videoTextHint')}</p>
        <input
          id={fileId}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
          disabled={locked}
          onChange={onPick}
          className="peer sr-only"
        />
        <label
          htmlFor={fileId}
          className={cn(
            'inline-flex min-h-11 cursor-pointer items-center rounded-card bg-primary px-4 font-semibold text-primary-fg',
            'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
            locked && 'cursor-not-allowed opacity-60',
          )}
        >
          {t('media.chooseFile')}
        </label>
        {/* R-W8: the region stays mounted and announces only the start. The toast gives the end. */}
        <p role="status" data-upload-status className="sr-only">
          {progress ? t('media.uploadStarted', { name: progress.name }) : ''}
        </p>
        {progress && (
          <div className="flex w-full flex-col gap-1 text-sm text-text">
            <span aria-hidden="true">
              {t('media.uploading', { name: progress.name, percent: progress.percent })}
            </span>
            <progress
              max={100}
              value={progress.percent}
              aria-label={t('media.uploadProgressLabel', { name: progress.name })}
              aria-valuetext={`${progress.percent}%`}
              className="h-2 w-full accent-primary"
            />
          </div>
        )}
      </div>
      <form onSubmit={(event) => void addYoutube(event)} noValidate className="flex flex-col gap-2">
        <Input
          ref={youtubeRef}
          label={t('media.youtubeLabel')}
          type="url"
          inputMode="url"
          placeholder={t('media.youtubePlaceholder')}
          value={youtube}
          error={youtubeError}
          onChange={(event) => setYoutube(event.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={busy || mediaOff}>
          {t('media.youtubeAdd')}
        </Button>
      </form>
    </div>
  );
}
