/**
 * Pure state of the sheet builder (section 6.2: logic outside the components). A reducer keeps the
 * workouts and items; `toRequest` normalizes the orders to 0..n-1 for the API contract.
 */
import type { CreateSheetRequest, Sheet, SheetWithExercises } from '@personallife/contracts';
import { t } from '../../i18n/index.ts';

export interface BuilderItem {
  id: string;
  exerciseId: string;
  exerciseName: string;
  sets: number;
  reps: string;
  load: string;
  /** Empty string = not set. */
  restSeconds: string;
  notes: string;
}

export interface BuilderWorkout {
  id: string;
  name: string;
  items: BuilderItem[];
}

export interface BuilderState {
  name: string;
  goal: string;
  validUntil: string;
  workouts: BuilderWorkout[];
  /** Index of the open tab. */
  activeWorkout: number;
}

export type BuilderAction =
  | { type: 'setHeader'; field: 'name' | 'goal' | 'validUntil'; value: string }
  | { type: 'addWorkout'; id?: string }
  | { type: 'renameWorkout'; index: number; name: string }
  | { type: 'removeWorkout'; index: number }
  | { type: 'moveWorkout'; index: number; direction: -1 | 1 }
  | { type: 'selectWorkout'; index: number }
  | {
      type: 'addItem';
      workoutIndex: number;
      exercise: { id: string; name: string };
      id?: string;
    }
  | {
      type: 'updateItem';
      workoutIndex: number;
      itemIndex: number;
      patch: Partial<Omit<BuilderItem, 'id' | 'exerciseId' | 'exerciseName'>>;
    }
  | { type: 'removeItem'; workoutIndex: number; itemIndex: number }
  | { type: 'moveItem'; workoutIndex: number; itemIndex: number; direction: -1 | 1 }
  | { type: 'replace'; state: BuilderState };

export const newId = (): string => crypto.randomUUID();

export function emptyBuilder(): BuilderState {
  return { name: '', goal: '', validUntil: '', workouts: [], activeWorkout: 0 };
}

/** "Treino A", "Treino B", ... */
export function nextWorkoutName(count: number): string {
  return `Treino ${String.fromCharCode(65 + (count % 26))}`;
}

function move<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item as T);
  return next;
}

function updateWorkout(
  state: BuilderState,
  index: number,
  fn: (w: BuilderWorkout) => BuilderWorkout,
): BuilderState {
  const workout = state.workouts[index];
  if (!workout) return state;
  return { ...state, workouts: state.workouts.map((w, i) => (i === index ? fn(w) : w)) };
}

export function builderReducer(state: BuilderState, action: BuilderAction): BuilderState {
  switch (action.type) {
    case 'setHeader':
      return { ...state, [action.field]: action.value };
    case 'addWorkout': {
      const workout: BuilderWorkout = {
        id: action.id ?? newId(),
        name: nextWorkoutName(state.workouts.length),
        items: [],
      };
      return {
        ...state,
        workouts: [...state.workouts, workout],
        activeWorkout: state.workouts.length,
      };
    }
    case 'renameWorkout':
      return updateWorkout(state, action.index, (w) => ({ ...w, name: action.name }));
    case 'removeWorkout': {
      if (!state.workouts[action.index]) return state;
      const workouts = state.workouts.filter((_, i) => i !== action.index);
      return {
        ...state,
        workouts,
        activeWorkout: Math.max(0, Math.min(state.activeWorkout, workouts.length - 1)),
      };
    }
    case 'moveWorkout': {
      const workouts = move(state.workouts, action.index, action.direction);
      if (workouts === state.workouts) return state;
      return { ...state, workouts, activeWorkout: action.index + action.direction };
    }
    case 'selectWorkout':
      return state.workouts[action.index] ? { ...state, activeWorkout: action.index } : state;
    case 'addItem':
      return updateWorkout(state, action.workoutIndex, (w) => ({
        ...w,
        items: [
          ...w.items,
          {
            id: action.id ?? newId(),
            exerciseId: action.exercise.id,
            exerciseName: action.exercise.name,
            sets: 3,
            reps: '10',
            load: '',
            restSeconds: '60',
            notes: '',
          },
        ],
      }));
    case 'updateItem':
      return updateWorkout(state, action.workoutIndex, (w) => ({
        ...w,
        items: w.items.map((item, i) =>
          i === action.itemIndex ? { ...item, ...action.patch } : item,
        ),
      }));
    case 'removeItem':
      return updateWorkout(state, action.workoutIndex, (w) => ({
        ...w,
        items: w.items.filter((_, i) => i !== action.itemIndex),
      }));
    case 'moveItem': {
      const workout = state.workouts[action.workoutIndex];
      if (!workout) return state;
      const items = move(workout.items, action.itemIndex, action.direction);
      if (items === workout.items) return state;
      return updateWorkout(state, action.workoutIndex, (w) => ({ ...w, items }));
    }
    case 'replace':
      return action.state;
    default:
      return state;
  }
}

/** Builder state from a saved sheet. `names` resolves the exercise ids (from `/sheets/:id/full`). */
export function fromSheet(sheet: Sheet | SheetWithExercises): BuilderState {
  const names = new Map(
    'exercises' in sheet ? sheet.exercises.map((e) => [e.id, e.name] as const) : [],
  );
  return {
    name: sheet.name,
    goal: sheet.goal ?? '',
    validUntil: sheet.validUntil ?? '',
    activeWorkout: 0,
    workouts: [...sheet.workouts]
      .sort((a, b) => a.order - b.order)
      .map((w) => ({
        id: w.id,
        name: w.name,
        items: [...w.items]
          .sort((a, b) => a.order - b.order)
          .map((i) => ({
            id: i.id,
            exerciseId: i.exerciseId,
            exerciseName: names.get(i.exerciseId) ?? t('sheets.exercises.notFound'),
            sets: i.sets,
            reps: i.reps,
            load: i.load ?? '',
            restSeconds: i.restSeconds === null ? '' : String(i.restSeconds),
            notes: i.notes ?? '',
          })),
      })),
  };
}

/** Local rules before the API call. Returns the pt-BR messages, empty when valid. */
export function validateBuilder(state: BuilderState): string[] {
  const errors: string[] = [];
  if (state.name.trim().length < 2) errors.push(t('sheets.builder.invalidName'));
  if (state.workouts.some((w) => w.name.trim() === ''))
    errors.push(t('sheets.builder.invalidWorkoutName'));
  const items = state.workouts.flatMap((w) => w.items);
  if (items.some((i) => i.reps.trim() === '')) errors.push(t('sheets.builder.invalidReps'));
  if (items.some((i) => !Number.isInteger(i.sets) || i.sets < 1 || i.sets > 20))
    errors.push(t('sheets.builder.invalidSets'));
  return errors;
}

/** Request body with the orders normalized to the position in the lists (RN10). */
export function toRequest(state: BuilderState): CreateSheetRequest {
  return {
    name: state.name.trim(),
    goal: state.goal.trim() === '' ? undefined : state.goal.trim(),
    validUntil: state.validUntil === '' ? undefined : state.validUntil,
    workouts: state.workouts.map((w, order) => ({
      id: w.id,
      name: w.name.trim(),
      order,
      items: w.items.map((i, itemOrder) => ({
        id: i.id,
        exerciseId: i.exerciseId,
        order: itemOrder,
        sets: i.sets,
        reps: i.reps.trim(),
        load: i.load.trim() === '' ? undefined : i.load.trim(),
        restSeconds: i.restSeconds === '' ? undefined : Number(i.restSeconds),
        notes: i.notes.trim() === '' ? undefined : i.notes.trim(),
      })),
    })),
  };
}

/** True when two builder states hold the same content (the open tab is ignored). */
export function sameContent(a: BuilderState, b: BuilderState): boolean {
  return JSON.stringify({ ...a, activeWorkout: 0 }) === JSON.stringify({ ...b, activeWorkout: 0 });
}
