import { Module } from '@nestjs/common';
import { EntitlementsModule } from '../entitlements/entitlements.module';
import { MediaModule } from '../media/media.module';
import { AssessmentsController } from './assessments.controller';
import { AssessmentsService } from './assessments.service';
import { LinkAssessmentsController } from './link-assessments.controller';

/**
 * Assessments (phase 2b). Importing this module also registers the `media` routes (`/v1/media/*`)
 * and the entitlements guard, so `app.module.ts` needs one entry only.
 */
@Module({
  imports: [EntitlementsModule, MediaModule],
  controllers: [AssessmentsController, LinkAssessmentsController],
  providers: [AssessmentsService],
  exports: [AssessmentsService],
})
export class AssessmentsModule {}
