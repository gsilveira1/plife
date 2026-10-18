import { Input } from '../../components/Input.tsx';
import { t } from '../../i18n/index.ts';
import { cn } from '../../utils/cn.ts';
import type { ExerciseFilters as Filters } from './api.ts';
import {
  bodyPartOptions,
  categoryOptions,
  equipmentOptions,
  levelOptions,
  muscleOptions,
} from './labels.ts';
import { Select } from './Select.tsx';

export interface ExerciseFiltersProps {
  /** The raw search text (before the debounce). */
  search: string;
  onSearch: (value: string) => void;
  filters: Filters;
  onChange: (filters: Filters) => void;
  /** Hides the scope chips (the picker shows every exercise). */
  compact?: boolean;
}

const SCOPES: { value: NonNullable<Filters['scope']>; label: () => string }[] = [
  { value: 'all', label: () => t('sheets.exercises.scopeAll') },
  { value: 'platform', label: () => t('sheets.exercises.scopePlatform') },
  { value: 'tenant', label: () => t('sheets.exercises.scopeTenant') },
];

/** Search box with the taxonomy filters of the library (section 8.3). */
export function ExerciseFilters({
  search,
  onSearch,
  filters,
  onChange,
  compact = false,
}: ExerciseFiltersProps) {
  const set = <K extends keyof Filters>(key: K, value: string) =>
    onChange({ ...filters, [key]: value === '' ? undefined : (value as Filters[K]) });
  const scope = filters.scope ?? 'all';
  return (
    <div className="flex flex-col gap-3">
      <Input
        label={t('sheets.exercises.searchLabel')}
        placeholder={t('sheets.exercises.searchPlaceholder')}
        type="search"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        autoComplete="off"
      />
      {!compact && (
        <div
          role="group"
          aria-label={t('sheets.exercises.scopeLabel')}
          className="flex flex-wrap gap-2"
        >
          {SCOPES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={scope === s.value}
              onClick={() => set('scope', s.value === 'all' ? '' : s.value)}
              className={cn(
                'min-h-10 rounded-full border px-4 text-sm font-medium',
                scope === s.value
                  ? 'border-primary bg-primary text-primary-fg'
                  : 'border-border bg-surface-raised text-text',
              )}
            >
              {s.label()}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5">
        <Select
          label={t('sheets.exercises.filterBodyPart')}
          emptyLabel={t('sheets.exercises.filterBodyPartAny')}
          options={bodyPartOptions()}
          value={filters.bodyPart ?? ''}
          onChange={(e) => set('bodyPart', e.target.value)}
        />
        <Select
          label={t('sheets.exercises.filterMuscle')}
          emptyLabel={t('sheets.exercises.filterAny')}
          options={muscleOptions()}
          value={filters.muscle ?? ''}
          onChange={(e) => set('muscle', e.target.value)}
        />
        <Select
          label={t('sheets.exercises.filterEquipment')}
          emptyLabel={t('sheets.exercises.filterAny')}
          options={equipmentOptions()}
          value={filters.equipment ?? ''}
          onChange={(e) => set('equipment', e.target.value)}
        />
        <Select
          label={t('sheets.exercises.filterCategory')}
          emptyLabel={t('sheets.exercises.filterAny')}
          options={categoryOptions()}
          value={filters.category ?? ''}
          onChange={(e) => set('category', e.target.value)}
        />
        <Select
          label={t('sheets.exercises.filterLevel')}
          emptyLabel={t('sheets.exercises.filterAny')}
          options={levelOptions()}
          value={filters.level ?? ''}
          onChange={(e) => set('level', e.target.value)}
        />
      </div>
    </div>
  );
}
