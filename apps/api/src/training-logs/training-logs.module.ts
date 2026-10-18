import { Module } from '@nestjs/common';
import { PoliciesModule } from '../authz/policies.module';
import { ExerciseMediaModule } from '../exercise-media/exercise-media.module';
import { LinkTrainingController } from './link-training.controller';
import { SheetReadRepository } from './sheet-read.repository';
import { TrainingLogsController } from './training-logs.controller';
import { TrainingLogsService } from './training-logs.service';

/** Training logs (section 7.1): sessions, sets, workout of the day, progress, dashboard. */
@Module({
  imports: [PoliciesModule, ExerciseMediaModule],
  controllers: [LinkTrainingController, TrainingLogsController],
  providers: [TrainingLogsService, SheetReadRepository],
  exports: [TrainingLogsService],
})
export class TrainingLogsModule {}
