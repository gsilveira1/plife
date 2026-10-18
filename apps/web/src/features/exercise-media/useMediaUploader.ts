import { MAX_MEDIA_PER_EXERCISE, parseYoutubeId } from '@personallife/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { t } from '../../i18n/index.ts';
import { isMediaDisabled } from './labels.ts';
import { checkMediaFile } from './upload.ts';

export interface UploadProgress {
  name: string;
  percent: number;
}

export interface MediaUploaderOptions {
  /** The number of items in the owner list (RN36: 6 at most). */
  count: number;
  /** Uploads one checked file. Rejects with the error of the API or of the storage. */
  onUpload: (file: File, caption: string, onProgress: (percent: number) => void) => Promise<void>;
  onYoutube: (url: string, caption: string) => Promise<void>;
  /** Gives the pt-BR text of a failed call. */
  errorText: (error: unknown) => string;
  probeDuration: (file: File) => Promise<number | null>;
}

type FocusTarget = 'rights' | 'youtube';

/** R-W9: the control that gets the focus after its error renders (a counter makes each request new). */
function useFocusAfterRender() {
  const rightsRef = useRef<HTMLInputElement>(null);
  const youtubeRef = useRef<HTMLInputElement>(null);
  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget; n: number }>({
    target: 'rights',
    n: 0,
  });

  useEffect(() => {
    if (focusRequest.n === 0) return;
    (focusRequest.target === 'rights' ? rightsRef : youtubeRef).current?.focus();
  }, [focusRequest]);

  const focusAfterRender = (target: FocusTarget) =>
    setFocusRequest((current) => ({ target, n: current.n + 1 }));
  return { rightsRef, youtubeRef, focusAfterRender };
}

/** Patch 2: MEDIA_DISABLED is not an error of the user. The uploader shows a notice and locks itself. */
function useUploadFeedback(errorText: (error: unknown) => string) {
  const [error, setError] = useState<string | null>(null);
  /** Patch 2: the API answered 503 MEDIA_DISABLED (the media is off in this environment). */
  const [mediaOff, setMediaOff] = useState(false);
  const fail = (failure: unknown) => {
    if (isMediaDisabled(failure)) setMediaOff(true);
    else setError(errorText(failure));
  };
  return { error, setError, mediaOff, fail };
}

/** RN42: nothing goes out before the rights checkbox. */
function useRightsGate(focusAfterRender: (target: FocusTarget) => void) {
  const [rights, setRights] = useState(false);
  const [rightsError, setRightsError] = useState(false);
  /** R-W9: a file picked before the rights checkbox. The check of the box sends it. */
  const [waitingFile, setWaitingFile] = useState<File | null>(null);
  const rightsConfirmed = (confirmed: boolean): boolean => {
    if (confirmed) return true;
    setRightsError(true);
    focusAfterRender('rights');
    return false;
  };
  return {
    rights,
    setRights,
    rightsError,
    setRightsError,
    waitingFile,
    setWaitingFile,
    rightsConfirmed,
  };
}

/** The state that the file upload and the YouTube link share. */
interface SendContext {
  caption: string;
  setCaption: (caption: string) => void;
  setBusy: (busy: boolean) => void;
  feedback: ReturnType<typeof useUploadFeedback>;
  gate: ReturnType<typeof useRightsGate>;
}

/** The upload of one file: the rights gate, the client checks (RN36, RN40), and the progress. */
function useFileSend(
  context: SendContext & Pick<MediaUploaderOptions, 'count' | 'onUpload' | 'probeDuration'>,
) {
  const { caption, setCaption, setBusy, feedback, gate, count, onUpload, probeDuration } = context;
  const [progress, setProgress] = useState<UploadProgress | null>(null);

  const send = async (file: File, confirmed = gate.rights) => {
    feedback.setError(null);
    if (!gate.rightsConfirmed(confirmed)) {
      gate.setWaitingFile(file);
      return;
    }
    gate.setWaitingFile(null);
    const problem = await checkMediaFile(file, count, probeDuration);
    if (problem) {
      feedback.setError(t(problem.key, problem.values));
      return;
    }
    setBusy(true);
    setProgress({ name: file.name, percent: 0 });
    try {
      await onUpload(file, caption, (percent) => setProgress({ name: file.name, percent }));
      setCaption('');
    } catch (failure) {
      feedback.fail(failure);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };
  return { progress, send };
}

/** The YouTube link: the id check, the RN36 limit, and the rights gate. */
function useYoutubeLink(
  context: SendContext &
    Pick<MediaUploaderOptions, 'onYoutube'> & {
      full: boolean;
      focusAfterRender: (target: FocusTarget) => void;
    },
) {
  const { caption, setCaption, setBusy, feedback, gate, onYoutube, full, focusAfterRender } =
    context;
  const [youtube, setYoutube] = useState('');
  const [youtubeError, setYoutubeError] = useState<string | undefined>(undefined);

  const addYoutube = async (event: FormEvent) => {
    event.preventDefault();
    feedback.setError(null);
    if (parseYoutubeId(youtube) === null) {
      setYoutubeError(t('media.youtubeInvalid'));
      focusAfterRender('youtube');
      return;
    }
    setYoutubeError(undefined);
    if (full) {
      feedback.setError(t('media.errorLimit', { max: MAX_MEDIA_PER_EXERCISE }));
      return;
    }
    if (!gate.rightsConfirmed(gate.rights)) return;
    setBusy(true);
    try {
      await onYoutube(youtube.trim(), caption);
      setYoutube('');
      setCaption('');
    } catch (failure) {
      feedback.fail(failure);
    } finally {
      setBusy(false);
    }
  };
  return { youtube, setYoutube, youtubeError, addYoutube };
}

/** The state and the actions of `MediaUploader`. */
export function useMediaUploader(options: MediaUploaderOptions) {
  const focus = useFocusAfterRender();
  const feedback = useUploadFeedback(options.errorText);
  const gate = useRightsGate(focus.focusAfterRender);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const full = options.count >= MAX_MEDIA_PER_EXERCISE;
  const locked = busy || full || feedback.mediaOff;
  const shared: SendContext = { caption, setCaption, setBusy, feedback, gate };
  const upload = useFileSend({ ...shared, ...options });
  const youtube = useYoutubeLink({
    ...shared,
    onYoutube: options.onYoutube,
    full,
    focusAfterRender: focus.focusAfterRender,
  });

  const onRightsChange = (checked: boolean) => {
    gate.setRights(checked);
    if (!checked) return;
    gate.setRightsError(false);
    if (gate.waitingFile && !locked) void upload.send(gate.waitingFile, true);
  };

  return {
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
  };
}
