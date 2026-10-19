import { MEDIA_CAPTION_MAX_LENGTH } from '@personallife/contracts';
import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import {
  RightsField,
  UploadDropzone,
  UploaderFeedback,
  YoutubeForm,
} from './MediaUploaderParts.tsx';
import { readVideoDuration } from './upload.ts';
import { useMediaUploader, type MediaUploaderOptions } from './useMediaUploader.ts';

export interface MediaUploaderProps extends Omit<MediaUploaderOptions, 'probeDuration'> {
  probeDuration?: (file: File) => Promise<number | null>;
}

/**
 * Upload part of the media manager: drag and drop or the file picker, the optional caption, the RN42
 * rights checkbox, and a YouTube link. The client checks (RN36, RN40) run before the upload.
 */
export function MediaUploader({ probeDuration = readVideoDuration, ...props }: MediaUploaderProps) {
  const {
    focus,
    feedback,
    gate,
    caption,
    setCaption,
    busy,
    locked,
    upload,
    youtube,
    onRightsChange,
  } = useMediaUploader({ ...props, probeDuration });

  return (
    <div className="flex flex-col gap-3">
      <UploaderFeedback mediaOff={feedback.mediaOff} error={feedback.error} />
      <RightsField
        inputRef={focus.rightsRef}
        checked={gate.rights}
        error={gate.rightsError}
        waitingFile={gate.waitingFile}
        onChange={onRightsChange}
      />
      <Input
        label={t('media.caption')}
        hint={t('media.captionHint')}
        value={caption}
        maxLength={MEDIA_CAPTION_MAX_LENGTH}
        onChange={(event) => setCaption(event.target.value)}
      />
      <UploadDropzone
        locked={locked}
        progress={upload.progress}
        onFile={(file) => void upload.send(file)}
      />
      <YoutubeForm
        inputRef={focus.youtubeRef}
        value={youtube.youtube}
        error={youtube.youtubeError}
        disabled={busy || feedback.mediaOff}
        onChange={youtube.setYoutube}
        onSubmit={youtube.addYoutube}
      />
    </div>
  );
}
