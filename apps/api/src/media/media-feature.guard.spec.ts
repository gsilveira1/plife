import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { AdminExerciseLibraryMediaController } from '../admin/exercise-library-media.controller';
import { MediaDisabledError } from '../common/errors/domain-error';
import type { AppConfig } from '../config/app-config';
import {
  ExerciseMediaController,
  TenantStorageController,
} from '../exercise-media/exercise-media.controller';
import { LocalMediaController } from './local-media.controller';
import { MEDIA_FEATURE, MediaEnabledGuard } from './media-feature.guard';
import { MediaController } from './media.controller';

describe('MediaEnabledGuard (patch 2)', () => {
  it('lets the request through when the media is on', () => {
    expect(new MediaEnabledGuard({ MEDIA_ENABLED: true } as AppConfig).canActivate()).toBe(true);
  });

  it('answers 503 MEDIA_DISABLED when the media is off', () => {
    const guard = new MediaEnabledGuard({ MEDIA_ENABLED: false } as AppConfig);
    expect(() => guard.canActivate()).toThrow(MediaDisabledError);
    try {
      guard.canActivate();
    } catch (error) {
      expect(error).toMatchObject({ code: 'MEDIA_DISABLED', status: 503 });
    }
  });
});

describe('@MediaFeature() on the media controllers (patch 2)', () => {
  it.each([
    ['MediaController', MediaController],
    ['LocalMediaController', LocalMediaController],
    ['ExerciseMediaController', ExerciseMediaController],
    ['TenantStorageController', TenantStorageController],
    ['AdminExerciseLibraryMediaController', AdminExerciseLibraryMediaController],
  ])('%s has the class guard and the metadata', (_name, controller) => {
    expect(Reflect.getMetadata(MEDIA_FEATURE, controller)).toBe(true);
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(MediaEnabledGuard);
  });
});
