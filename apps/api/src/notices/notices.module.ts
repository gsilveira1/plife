import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventJobsModule } from '../jobs/event-jobs';
import { NoticeMailJobs } from './notice-mail.jobs';
import { EventJobsNoticeMailQueue, NoticeMailQueue, NoticeMailSender } from './notice-mail.queue';
import { NOTICE_RECIPIENTS, noticeRecipients } from './notice-recipients';
import { NoticeRetentionService } from './notice-retention.service';
import { NoticesController } from './notices.controller';
import { NoticesRepository } from './notices.repository';
import { NoticesService } from './notices.service';

/**
 * The in-app notices (notices plan, step 2). `TenancyModule` (Prisma) and `CommonModule` (the clock) are
 * global. The module exports `NoticesService`: a module that raises or resolves a notice imports
 * `NoticesModule` and calls `raise` or `resolve` with its own tenant transaction. Step 3: the module also
 * exports `NoticeRetentionService` (the job `notices.purge` and the removal of a member).
 * Step 6: the urgent notice e-mail (`notices.mail`). `AuthModule` gives the mail port.
 */
@Module({
  imports: [AuthModule, EventJobsModule],
  controllers: [NoticesController],
  providers: [
    NoticesService,
    NoticesRepository,
    NoticeRetentionService,
    { provide: NOTICE_RECIPIENTS, useValue: noticeRecipients },
    { provide: NoticeMailQueue, useClass: EventJobsNoticeMailQueue },
    NoticeMailSender,
    NoticeMailJobs,
  ],
  exports: [NoticesService, NoticeRetentionService],
})
export class NoticesModule {}
