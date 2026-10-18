import type { ExerciseMedia } from '@personallife/contracts';
import { render, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app/AppProviders.tsx';
import { fakeHttp, makeContainer } from '../exercises/test-utils.tsx';
import { EXERCISE_ID, imageMedia, trainerMedia, variantUrl } from '../exercise-media/fixtures.ts';
import { BuilderThumb } from './BuilderThumb.tsx';

describe('BuilderThumb', () => {
  it('uses the RN38 rule of the API: a READY tenant item with broken variants does not hide the platform media (R-A11)', async () => {
    const http = fakeHttp();
    const container = makeContainer(http);
    const broken: ExerciseMedia = trainerMedia(imageMedia('t'), { variants: null });
    const platform = trainerMedia(imageMedia('p'), { owner: 'PLATFORM', tenantId: null });
    http.get.mockResolvedValue({
      tenant: [broken],
      platform: [platform],
      visibleOwner: 'PLATFORM',
    });
    const view = render(
      <AppProviders container={container}>
        <BuilderThumb exerciseId={EXERCISE_ID} exerciseName="Supino" known={undefined} />
      </AppProviders>,
    );
    await waitFor(() =>
      expect(view.container.querySelector('img')).toHaveAttribute('src', variantUrl('p', 'thumb')),
    );
  });
});
