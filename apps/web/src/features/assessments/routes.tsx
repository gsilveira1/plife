/**
 * Route tree of the assessments slice (trainer area). The orchestrator passes it to
 * `createTrainerRouter(container, assessmentsRoutes(() => rootRoute, container))`.
 */
import { createRoute, useNavigate, useParams, type AnyRoute } from '@tanstack/react-router';
import type { Container } from '../../services/container.ts';
import { AssessmentDetailPage } from './AssessmentDetailPage.tsx';
import { AssessmentsListPage } from './AssessmentsListPage.tsx';
import { NewAssessmentPage } from './NewAssessmentPage.tsx';

export const assessmentsPath = (clientId: string) => `/clients/${clientId}/assessments`;
export const assessmentPath = (assessmentId: string) => `/assessments/${assessmentId}`;

export function assessmentsRoutes(parent: () => AnyRoute, container: Container): AnyRoute[] {
  const listRoute = createRoute({
    getParentRoute: parent,
    path: '/clients/$clientId/assessments',
    component: function AssessmentsListRoute() {
      const { clientId } = listRoute.useParams() as { clientId: string };
      const navigate = useNavigate();
      return (
        <AssessmentsListPage
          container={container}
          clientId={clientId}
          onNew={(type) =>
            void navigate({
              to: `${assessmentsPath(clientId)}/${type === 'SKINFOLD' ? 'skinfold' : 'posture'}/new`,
            })
          }
          onOpen={(assessmentId) => void navigate({ to: assessmentPath(assessmentId) })}
          onBack={() => void navigate({ to: `/clients/${clientId}` })}
        />
      );
    },
  });

  const newRoute = (type: 'SKINFOLD' | 'POSTURE') =>
    createRoute({
      getParentRoute: parent,
      path: `/clients/$clientId/assessments/${type === 'SKINFOLD' ? 'skinfold' : 'posture'}/new`,
      component: function NewAssessmentRoute() {
        const { clientId } = useParams({ strict: false }) as { clientId: string };
        const navigate = useNavigate();
        return (
          <NewAssessmentPage
            container={container}
            clientId={clientId}
            type={type}
            onCreated={(assessment) => void navigate({ to: assessmentPath(assessment.id) })}
            onBack={() => void navigate({ to: assessmentsPath(clientId) })}
          />
        );
      },
    });

  const detailRoute = createRoute({
    getParentRoute: parent,
    path: '/assessments/$assessmentId',
    component: function AssessmentDetailRoute() {
      const { assessmentId } = detailRoute.useParams() as { assessmentId: string };
      const navigate = useNavigate();
      return (
        <AssessmentDetailPage
          container={container}
          assessmentId={assessmentId}
          onBack={(clientId) =>
            void navigate({ to: clientId ? assessmentsPath(clientId) : '/clients' })
          }
          onDeleted={(clientId) => void navigate({ to: assessmentsPath(clientId) })}
        />
      );
    },
  });

  return [listRoute, newRoute('SKINFOLD'), newRoute('POSTURE'), detailRoute];
}
