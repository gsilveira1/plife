import { EmptyState } from '../../components/EmptyState.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { t } from '../../i18n/index.ts';

/** Route placeholder that wave 2 replaces. */
export function Placeholder({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title={t('common.comingSoon')} body={t('common.comingSoonBody')} />
    </>
  );
}
