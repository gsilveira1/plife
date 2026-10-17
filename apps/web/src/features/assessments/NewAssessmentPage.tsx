import { useQuery } from '@tanstack/react-query';
import type { Assessment, AssessmentType } from '@personallife/contracts';
import { Button } from '../../components/Button.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { t, tError } from '../../i18n/index.ts';
import type { Container } from '../../services/container.ts';
import { isHttpError } from '../../services/http.ts';
import { assessmentKeys, fetchClient } from './api.ts';
import { PostureForm } from './PostureForm.tsx';
import { SkinfoldForm } from './SkinfoldForm.tsx';

export interface NewAssessmentPageProps {
  container: Container;
  clientId: string;
  type: AssessmentType;
  onCreated: (assessment: Assessment) => void;
  onBack: () => void;
}

/** Loads the client (sex, birth date, flags) and renders the form of the type. */
export function NewAssessmentPage({
  container,
  clientId,
  type,
  onCreated,
  onBack,
}: NewAssessmentPageProps) {
  const client = useQuery({
    queryKey: assessmentKeys.client(clientId),
    queryFn: () => fetchClient(container.http, clientId),
  });
  const handleCreated = (assessment: Assessment) => {
    void container.queryClient.invalidateQueries({ queryKey: ['assessments'] });
    onCreated(assessment);
  };
  const enabled = client.data?.entitlements[`${type}_ASSESSMENT`] ?? false;
  return (
    <>
      <PageHeader
        title={
          type === 'SKINFOLD'
            ? t('assessments.skinfold.formTitle')
            : t('assessments.posture.formTitle')
        }
        subtitle={client.data?.name}
        leading={
          <Button variant="ghost" onClick={onBack}>
            {t('assessments.backToList')}
          </Button>
        }
      />
      {client.isPending && <Skeleton lines={6} />}
      {client.isError && (
        <p role="alert" className="text-sm text-danger">
          {isHttpError(client.error) ? tError(client.error.code) : t('common.networkError')}
        </p>
      )}
      {client.data && !enabled && (
        <p role="alert" className="rounded-card bg-warning p-3 text-sm text-warning-fg">
          {t('assessments.flagOffHint')}
        </p>
      )}
      {client.data && enabled && type === 'SKINFOLD' && (
        <SkinfoldForm container={container} client={client.data} onCreated={handleCreated} />
      )}
      {client.data && enabled && type === 'POSTURE' && (
        <PostureForm container={container} clientId={clientId} onCreated={handleCreated} />
      )}
    </>
  );
}
