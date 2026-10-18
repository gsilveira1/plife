import { Module } from '@nestjs/common';
import { PlatformPlansController } from './platform-plans.controller';
import { PlatformPlansService } from './platform-plans.service';

/** Patch 2 (section 16.2): the read-only catalog of the platform plans for a trainer. */
@Module({
  controllers: [PlatformPlansController],
  providers: [PlatformPlansService],
})
export class PlatformPlansModule {}
