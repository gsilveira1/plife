/** One training session with its sets. The client history tab and the trainer pages share it. */
import type { TrainingSession } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function formatSessionDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export interface SessionCardProps {
  session: TrainingSession;
  exerciseName: (exerciseId: string) => string;
}

/** One session of the history, with the sets behind a disclosure. */
export function SessionCard({ session, exerciseName }: SessionCardProps) {
  const groups = new Map<string, TrainingSession['sets']>();
  for (const set of session.sets) {
    const list = groups.get(set.exerciseId) ?? [];
    list.push(set);
    groups.set(set.exerciseId, list);
  }
  return (
    <li className="rounded-card border border-border bg-surface-raised p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-text">{session.workoutName}</p>
        <p className="text-sm text-text-muted">{formatSessionDate(session.startedAt)}</p>
      </div>
      <p className="text-sm text-text-muted">
        {t('training.historySets', { count: session.sets.length })}
        {' · '}
        {session.finishedAt === null
          ? t('training.historyOpen')
          : session.perceivedEffort !== null
            ? t('training.historyEffort', { value: session.perceivedEffort })
            : session.mode === 'IN_PERSON'
              ? t('training.modeInPerson')
              : t('training.modeSelfGuided')}
        {session.recordedBy === 'TRAINER' ? ` · ${t('training.historyRecordedByTrainer')}` : ''}
      </p>
      {session.sets.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-medium text-primary">
            {t('training.historyDetails')}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {[...groups.entries()].map(([exerciseId, sets]) => (
              <li key={exerciseId} className="text-sm text-text">
                <p className="font-medium">{exerciseName(exerciseId)}</p>
                <ul className="pl-3 text-text-muted">
                  {sets
                    .slice()
                    .sort((a, b) => a.setNumber - b.setNumber)
                    .map((set) => (
                      <li key={set.id}>
                        {t('training.setLabel', { number: set.setNumber })}:{' '}
                        {set.loadKg === null
                          ? t('training.setValuesNoLoad', { reps: set.reps ?? 0 })
                          : t('training.setValues', { reps: set.reps ?? 0, load: set.loadKg })}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
