import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/Button.tsx';
import { EmptyState } from '../../../components/EmptyState.tsx';
import { PageHeader } from '../../../components/PageHeader.tsx';
import { Skeleton } from '../../../components/Skeleton.tsx';
import { t, tError } from '../../../i18n/index.ts';
import type { Container } from '../../../services/container.ts';
import { isHttpError } from '../../../services/http.ts';
import { fetchTemplates, templatesQueryKey } from '../api.ts';

export interface TemplatesPageProps {
  container: Container;
}

/** `/anamnesis-templates`: the platform template and the tenant templates (latest version of each). */
export function TemplatesPage({ container }: TemplatesPageProps) {
  const list = useQuery({
    queryKey: templatesQueryKey,
    queryFn: () => fetchTemplates(container.http),
  });
  return (
    <>
      <PageHeader
        title={t('anamnesis.templatesTitle')}
        subtitle={t('anamnesis.templatesSubtitle')}
      />
      {list.isPending && <Skeleton lines={4} />}
      {list.isError && (
        <EmptyState
          title={isHttpError(list.error) ? tError(list.error.code) : t('common.networkError')}
          action={
            <Button variant="secondary" onClick={() => void list.refetch()}>
              {t('common.retry')}
            </Button>
          }
        />
      )}
      {list.data && list.data.items.length === 0 && (
        <EmptyState title={t('anamnesis.templatesEmpty')} />
      )}
      {list.data && list.data.items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {list.data.items.map((template) => {
            const questions = template.schema.sections.reduce(
              (sum, s) => sum + s.questions.length,
              0,
            );
            const isPlatform = template.tenantId === null;
            return (
              <li
                key={template.id}
                className="flex flex-col gap-2 rounded-card border border-border bg-surface-raised p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold text-text">{template.name}</h2>
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary-soft-fg">
                    {isPlatform ? t('anamnesis.platformTemplate') : t('anamnesis.tenantTemplate')}
                  </span>
                  <span className="text-xs text-text-muted">
                    {t('anamnesis.versionLabel', { version: template.version })}
                  </span>
                </div>
                <p className="text-sm text-text-muted">
                  {t('anamnesis.sectionsCount', { count: template.schema.sections.length })}
                  {' · '}
                  {t('anamnesis.questionsCount', { count: questions })}
                </p>
                <div>
                  <Link
                    to={`/anamnesis-templates/${template.id}/edit`}
                    className="inline-flex min-h-11 items-center rounded-card bg-primary-soft px-4 text-sm font-semibold text-primary-soft-fg"
                  >
                    {isPlatform ? t('anamnesis.copyTemplate') : t('anamnesis.editTemplate')}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
