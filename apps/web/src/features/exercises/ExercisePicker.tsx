import type { Exercise } from '@personallife/contracts';
import { useState } from 'react';
import { Modal } from '../../components/Modal.tsx';
import { t } from '../../i18n/index.ts';
import type { ExerciseFilters as Filters } from './api.ts';
import { ExerciseFilters } from './ExerciseFilters.tsx';
import { ExerciseList } from './ExerciseList.tsx';
import { useDebouncedValue } from './useDebouncedValue.ts';

export interface ExercisePickerProps {
  open: boolean;
  onClose: () => void;
  onPick: (exercise: Exercise) => void;
}

/** Search modal of the sheet builder. It reuses the query and the filters of the library page. */
export function ExercisePicker({ open, onClose, onPick }: ExercisePickerProps) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const q = useDebouncedValue(search.trim(), 300);
  return (
    <Modal open={open} title={t('sheets.exercises.pickerTitle')} onClose={onClose}>
      {open && (
        <div className="flex max-h-[70dvh] flex-col gap-3 overflow-y-auto">
          <ExerciseFilters
            search={search}
            onSearch={setSearch}
            filters={filters}
            onChange={setFilters}
            compact
          />
          <ExerciseList
            filters={{ ...filters, q: q || undefined }}
            actionLabel={t('sheets.exercises.pickerPick')}
            onSelect={(exercise) => {
              onPick(exercise);
              onClose();
            }}
          />
        </div>
      )}
    </Modal>
  );
}
