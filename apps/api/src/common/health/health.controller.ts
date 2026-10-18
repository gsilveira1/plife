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
   * The process can serve traffic: the database answers, and (finding P2-A3) each job runner that this
   * process must run is `running`. Otherwise 503, so the platform stops the traffic to this machine and a
   * rolling deploy stops at the new version.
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
    for (const runner of this.runners.checks()) {
      checks[runner.check] = runner.state;
      if (!runner.ready) {
        ready = false;
        this.logger.warn({ check: runner.check, state: runner.state }, 'readiness check failed');
      }
    }
    response.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'error', checks });
  }
}
