import { resolveUsableExerciseMedia, type ResolvedExerciseMedia } from '@personallife/contracts';
import { useMemo } from 'react';
import { getContainer } from '../../services/container.ts';
import { tenantMediaApi, useExerciseMediaList } from '../exercise-media/api.ts';
import { ExerciseMediaThumb } from '../exercise-media/ExerciseMediaThumb.tsx';

/** What the builder already knows about an exercise: the sheet gives the media, the picker the muscles. */
export interface KnownExercise {
  media?: readonly ResolvedExerciseMedia[];
  primaryMuscles?: readonly string[];
}

interface ThumbProps {
  exerciseId: string;
  exerciseName: string;
  known: KnownExercise | undefined;
}

/** An exercise that the sheet does not have yet (just picked): reads its media list once (RN38). */
function FetchedThumb({ exerciseId, exerciseName, known }: ThumbProps) {
  const api = useMemo(() => tenantMediaApi(getContainer().http), []);
  const { query } = useExerciseMediaList(api, exerciseId);
  // R-A11: the same RN38 rule as the API, with the "usable" filter (a READY item with broken variants
  // does not hide the other list).
  const media = query.data
    ? resolveUsableExerciseMedia(query.data.tenant, query.data.platform).items
    : [];
  return (
    <ExerciseMediaThumb
      media={media}
      exerciseName={exerciseName}
      primaryMuscles={known?.primaryMuscles}
      size="sm"
      decorative
    />
  );
}

/**
 * Thumbnail of an exercise in the sheet builder (section 15.4). The media of the saved sheet comes with
 * the sheet (no request). Only a newly picked exercise reads its media list.
 */
export function BuilderThumb(props: ThumbProps) {
  if (props.known?.media) {
    return (
      <ExerciseMediaThumb
        media={props.known.media}
        exerciseName={props.exerciseName}
        primaryMuscles={props.known.primaryMuscles}
        size="sm"
        decorative
      />
    );
  }
  return <FetchedThumb {...props} />;
}
