import { MEDIA_LIMITS } from '@personallife/contracts';
import {
  useId,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type RefObject,
} from 'react';
import { Button } from '../../components/Button.tsx';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import { MediaDisabledNotice } from './MediaDisabledNotice.tsx';
import type { UploadProgress } from './useMediaUploader.ts';

const MIB = 1024 * 1024;

export interface RightsFieldProps {
  inputRef: RefObject<HTMLInputElement | null>;
  checked: boolean;
  error: boolean;
  /** R-W9: the file that waits for the check of the box. */
  waitingFile: File | null;
  onChange: (checked: boolean) => void;
}

/** RN42: the rights checkbox, its error, and the notice of a file that waits for it. */
export function RightsField({ inputRef, checked, error, waitingFile, onChange }: RightsFieldProps) {
  const rightsId = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <input
          ref={inputRef}
          id={rightsId}
          type="checkbox"
          checked={checked}
          aria-invalid={error || undefined}
          aria-describedby={error ? `${rightsId}-error` : undefined}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <label htmlFor={rightsId} className="text-sm text-text">
          {t('media.rights')}
        </label>
      </div>
      {error && (
        <p id={`${rightsId}-error`} className="text-sm text-danger">
          {t('media.rightsRequired')}
        </p>
      )}
      {waitingFile && !checked && (
        <p className="text-sm text-text-muted">
          {t('media.fileWaitsForRights', { name: waitingFile.name })}
        </p>
      )}
    </div>
  );
}

/** R-W8: the region stays mounted and announces only the start. The toast gives the end. */
function UploadStatus({ progress }: { progress: UploadProgress | null }) {
  return (
    <>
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
    </>
  );
}

/** The text of the dropzone: the action, the limits of RN40, and the text alternative of a video. */
function DropzoneHints() {
  return (
    <>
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
    </>
  );
}

/** The hidden file input and its visible label (the `peer` classes need the two as siblings). */
function FilePicker({ locked, onFile }: { locked: boolean; onFile: (file: File) => void }) {
  const fileId = useId();
  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onFile(file);
  };
  return (
    <>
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
    </>
  );
}

export interface UploadDropzoneProps {
  locked: boolean;
  progress: UploadProgress | null;
  onFile: (file: File) => void;
}

/** Drag and drop or the file picker, with the limits of RN40 and the upload progress. */
export function UploadDropzone({ locked, progress, onFile }: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false);

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && !locked) onFile(file);
  };

  return (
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
      <DropzoneHints />
      <FilePicker locked={locked} onFile={onFile} />
      <UploadStatus progress={progress} />
    </div>
  );
}

/** The notice of MEDIA_DISABLED (patch 2) and the error of the last action. */
export function UploaderFeedback({ mediaOff, error }: { mediaOff: boolean; error: string | null }) {
  return (
    <>
      <MediaDisabledNotice active={mediaOff} />
      {error && (
        <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger-soft-fg">
          {error}
        </p>
      )}
    </>
  );
}

export interface YoutubeFormProps {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent) => Promise<void>;
}

/** The YouTube link field and its button. */
export function YoutubeForm({
  inputRef,
  value,
  error,
  disabled,
  onChange,
  onSubmit,
}: YoutubeFormProps) {
  return (
    <form onSubmit={(event) => void onSubmit(event)} noValidate className="flex flex-col gap-2">
      <Input
        ref={inputRef}
        label={t('media.youtubeLabel')}
        type="url"
        inputMode="url"
        placeholder={t('media.youtubePlaceholder')}
        value={value}
        error={error}
        onChange={(event) => onChange(event.target.value)}
      />
      <Button type="submit" variant="secondary" disabled={disabled}>
        {t('media.youtubeAdd')}
      </Button>
    </form>
  );
}
