import type { Exercise } from '@personallife/contracts';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.tsx';
import { t } from '../../i18n/index.ts';
import { useAuth } from '../../app/hooks.ts';
import type { ExerciseFilters as Filters } from './api.ts';
import { ExerciseDetail } from './ExerciseDetail.tsx';
import { ExerciseFilters } from './ExerciseFilters.tsx';
import { ExerciseList } from './ExerciseList.tsx';
import { useDebouncedValue } from './useDebouncedValue.ts';

/** `/exercises`: search with debounce, filters, infinite list, and the detail drawer. */
export function ExercisesPage() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [selected, setSelected] = useState<Exercise | null>(null);
  const q = useDebouncedValue(search.trim(), 300);
  const canWrite = useAuth((s) => s.can('exercise:write'));
  return (
    <>
      <PageHeader
        title={t('sheets.exercises.title')}
        subtitle={t('sheets.exercises.subtitle')}
        actions={
          canWrite ? (
            <Link
              to="/exercises/new"
              className="inline-flex min-h-11 items-center justify-center rounded-card bg-primary px-4 font-semibold text-primary-fg"
            >
              {t('sheets.exercises.newAction')}
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-4">
        <ExerciseFilters
          search={search}
          onSearch={setSearch}
          filters={filters}
          onChange={setFilters}
        />
        <ExerciseList filters={{ ...filters, q: q || undefined }} onSelect={setSelected} />
      </div>
      <ExerciseDetail exercise={selected} onClose={() => setSelected(null)} canWrite={canWrite} />
    </>
  );
}
