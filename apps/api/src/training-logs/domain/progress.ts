import type { ProgressPoint } from '@personallife/contracts';

/** One set row of a finished session, as the progress query returns it. */
export interface ProgressSetRow {
  sessionId: string;
  /** Date of the session: `finishedAt`, or `startedAt` when the row has no finish time. */
  date: Date;
  reps: number | null;
  loadKg: number | string | null;
  done: boolean;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Progress of one exercise (phase 5): for each session, the best load, the total volume (sum of
 * reps x load), the total reps, and the number of sets. Sets marked not done are ignored.
 * The result is ordered by date, oldest first.
 */
export function aggregateProgress(rows: readonly ProgressSetRow[]): ProgressPoint[] {
  const bySession = new Map<string, ProgressPoint & { sortDate: Date }>();
  for (const row of rows) {
    if (!row.done) continue;
    const load = row.loadKg === null ? null : Number(row.loadKg);
    const reps = row.reps ?? 0;
    let point = bySession.get(row.sessionId);
    if (!point) {
      point = {
        sessionId: row.sessionId,
        date: row.date.toISOString(),
        sortDate: row.date,
        maxLoadKg: null,
        totalVolumeKg: 0,
        totalReps: 0,
        sets: 0,
      };
      bySession.set(row.sessionId, point);
    }
    point.sets += 1;
    point.totalReps += reps;
    if (load !== null && Number.isFinite(load)) {
      point.totalVolumeKg = round2(point.totalVolumeKg + reps * load);
      if (point.maxLoadKg === null || load > point.maxLoadKg) point.maxLoadKg = load;
    }
  }
  return [...bySession.values()]
    .sort(
      (a, b) =>
        a.sortDate.getTime() - b.sortDate.getTime() || a.sessionId.localeCompare(b.sessionId),
    )
    .map(({ sortDate: _sortDate, ...point }) => point);
}
