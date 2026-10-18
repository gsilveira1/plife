/**
 * Server state of the exercise library (TanStack Query over `container.http`).
 * The keys are exported so the sheet builder can reuse the search of the picker.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Exercise,
  ExercisePage,
  type ListExercisesQuery,
  type SaveExerciseRequest,
} from '@personallife/contracts';
import { getContainer } from '../../services/container.ts';

export type ExerciseFilters = Partial<
  Pick<
    ListExercisesQuery,
    'q' | 'category' | 'muscle' | 'equipment' | 'level' | 'bodyPart' | 'scope'
  >
>;

export const PAGE_SIZE = 30;

export const exerciseKeys = {
  all: ['exercises'] as const,
  list: (filters: ExerciseFilters) => ['exercises', 'list', filters] as const,
  detail: (id: string) => ['exercises', 'detail', id] as const,
};

export function exercisesPath(filters: ExerciseFilters, cursor: string | null): string {
  const params = new URLSearchParams();
  params.set('limit', String(PAGE_SIZE));
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, String(value));
  }
  if (cursor) params.set('cursor', cursor);
  return `/v1/exercises?${params.toString()}`;
}

export function useExercisesInfinite(filters: ExerciseFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: exerciseKeys.list(filters),
    queryFn: ({ pageParam }) =>
      getContainer().http.get(exercisesPath(filters, pageParam), { schema: ExercisePage }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useExercise(id: string | null) {
  return useQuery({
    queryKey: exerciseKeys.detail(id ?? ''),
    queryFn: () => getContainer().http.get(`/v1/exercises/${id}`, { schema: Exercise }),
    enabled: id !== null,
  });
}

export function useSaveExercise() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id?: string; body: SaveExerciseRequest }) =>
      id
        ? getContainer().http.put(`/v1/exercises/${id}`, body, { schema: Exercise })
        : getContainer().http.post('/v1/exercises', body, { schema: Exercise }),
    onSuccess: (saved) => {
      queryClient.setQueryData(exerciseKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: exerciseKeys.all });
    },
  });
}

export function useDeleteExercise() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => getContainer().http.delete<void>(`/v1/exercises/${id}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: exerciseKeys.all }),
  });
}
