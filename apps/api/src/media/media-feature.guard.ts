import { Inject, Injectable, SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import type { CanActivate } from '@nestjs/common';
import { MediaDisabledError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';

/** The metadata key of `@MediaFeature()`. The route test of `MEDIA_ENABLED=false` reads it. */
export const MEDIA_FEATURE = 'personallife:media-feature';

/**
 * Patch 2 (section 16.5): with `MEDIA_ENABLED=false`, every route of a media controller answers
 * 503 `MEDIA_DISABLED` (Problem Details). It is a controller guard, so it runs after the global guards:
 * a protected route still answers 401 or 403 first, and the guard tells nothing to an anonymous caller.
 */
@Injectable()
export class MediaEnabledGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(): boolean {
    if (!this.config.MEDIA_ENABLED) throw new MediaDisabledError();
    return true;
  }
}

/**
 * Marks a media controller: the exercise media routes (tenant and admin library), the upload routes of the
 * `media` module, and the local media routes. Put it on the class, so a new route of the controller gets
 * the check too.
 */
export function MediaFeature(): ClassDecorator {
  return applyDecorators(SetMetadata(MEDIA_FEATURE, true), UseGuards(MediaEnabledGuard));
}
