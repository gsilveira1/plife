/**
 * Route tree of the exercise library. `/exercises` replaces the placeholder section of the trainer router.
 */
import { createRoute, redirect, type AnyRoute } from '@tanstack/react-router';
import { t } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { requirePermission } from '../../routes/guards.ts';
import { ExerciseForm } from './ExerciseForm.tsx';
import { ExercisesPage } from './ExercisesPage.tsx';

export function exercisesRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const auth = container.authStore;
  const guard = (path: string) => () => {
    const result = requirePermission(auth.getState(), path, 'exercise:read', '/');
    if (!result.allow && result.reason === 'forbidden') {
      container.uiStore.getState().pushToast(t('trainer.noPermission'), 'warning');
      throw redirect({ to: result.redirectTo });
    }
  };
  const list = createRoute({
    getParentRoute: parent,
    path: '/exercises',
    beforeLoad: guard('/exercises'),
    component: ExercisesPage,
  });
  const create = createRoute({
    getParentRoute: parent,
    path: '/exercises/new',
    beforeLoad: guard('/exercises/new'),
    component: () => <ExerciseForm />,
  });
  const edit = createRoute({
    getParentRoute: parent,
    path: '/exercises/$exerciseId/edit',
    beforeLoad: guard('/exercises'),
    component: function EditExerciseRoute() {
      const { exerciseId } = edit.useParams();
      return <ExerciseForm exerciseId={exerciseId} />;
    },
  });
  return [list, create, edit];
}
