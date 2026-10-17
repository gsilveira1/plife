import { Controller, Get, HttpCode, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { getLogger } from '../../telemetry/logger';
import { PrismaService } from '../../tenancy/prisma.service';
import { Public } from '../decorators/public.decorator';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = getLogger('health');

  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  @HttpCode(200)
  async ready(@Res() response: Response): Promise<void> {
    try {
      await this.prisma.base.$queryRaw`SELECT 1`;
      response.status(200).json({ status: 'ok', checks: { database: 'ok' } });
    } catch (error) {
      this.logger.error({ err: error }, 'readiness check failed: database');
      response.status(503).json({ status: 'error', checks: { database: 'error' } });
    }
  }
}
