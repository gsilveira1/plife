import { Controller, Get, HttpCode, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { errorSummary } from '../../jobs/job-errors';
import { getLogger } from '../../telemetry/logger';
import { PrismaService } from '../../tenancy/prisma.service';
import { Public } from '../decorators/public.decorator';
import { RunnerHealth } from './runner-health';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = getLogger('health');

  constructor(
    private readonly prisma: PrismaService,
    private readonly runners: RunnerHealth,
  ) {}

  /** The process runs. It checks nothing else, so a database or job problem never restarts it. */
  @Public()
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /**
   * The process can serve traffic when the database answers (else 503). Finding P2-A3: the body also
   * reports each job runner that this process must run. A runner that is not `running` gives the status
   * `degraded` with 200, not 503: the HTTP routes work without the jobs, and one API machine must not lose
   * all its traffic for a job problem. The metric `personallife.jobs.start_exhausted` gives the alert.
   */
  @Public()
  @Get('ready')
  @HttpCode(200)
  async ready(@Res() response: Response): Promise<void> {
    const checks: Record<string, string> = {};
    let ready = true;
    try {
      await this.prisma.base.$queryRaw`SELECT 1`;
      checks['database'] = 'ok';
    } catch (error) {
      ready = false;
      checks['database'] = 'error';
      this.logger.error({ ...errorSummary(error) }, 'readiness check failed: database');
    }
    let degraded = false;
    for (const runner of this.runners.checks()) {
      checks[runner.check] = runner.state;
      if (!runner.running) {
        degraded = true;
        this.logger.warn(
          { check: runner.check, state: runner.state },
          'readiness: job runner degraded',
        );
      }
    }
    const status = !ready ? 'error' : degraded ? 'degraded' : 'ok';
    response.status(ready ? 200 : 503).json({ status, checks });
  }
}
