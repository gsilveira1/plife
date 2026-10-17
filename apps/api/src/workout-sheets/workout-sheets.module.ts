import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PoliciesModule } from '../authz/policies.module';
import { ExercisesModule } from '../exercises/exercises.module';
import { WorkoutSheetsController } from './workout-sheets.controller';
import { WorkoutSheetsRepository } from './workout-sheets.repository';
import { WorkoutSheetsService } from './workout-sheets.service';

@Module({
  imports: [AuditModule, PoliciesModule, ExercisesModule],
  controllers: [WorkoutSheetsController],
  providers: [WorkoutSheetsService, WorkoutSheetsRepository],
  exports: [WorkoutSheetsService],
})
export class WorkoutSheetsModule {}
