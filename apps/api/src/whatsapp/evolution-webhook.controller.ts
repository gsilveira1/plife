import { Body, Controller, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../common/decorators/public.decorator';
import { UnauthenticatedError } from '../common/errors/domain-error';
import { APP_CONFIG } from '../config/app-config';
import type { AppConfig } from '../config/app-config';
import { constantTimeEqual } from '../crypto/crypto.service';
import { getLogger } from '../telemetry/logger';
import {
  EVOLUTION_WEBHOOK_PATH,
  EVOLUTION_WEBHOOK_SECRET_HEADER,
  phoneOfJid,
} from './evolution-client';
import type { ConnectionChange } from './sender-state';
import { WhatsappSenderService } from './whatsapp-sender.service';

const ConnectionUpdate = z.object({
  event: z.literal('connection.update'),
  instance: z.uuid(),
  data: z.object({
    state: z.enum(['open', 'connecting', 'close', 'refused']),
    statusReason: z.number().int().nullish(),
    /** The WhatsApp id of the number, in the state `open`. */
    wuid: z.string().nullish(),
  }),
});

function toChange(data: z.infer<typeof ConnectionUpdate>['data']): ConnectionChange {
  if (data.state === 'open') return { state: 'open', phone: phoneOfJid(data.wuid) };
  if (data.state === 'connecting') return { state: 'connecting' };
  return { state: 'close', reason: data.statusReason ?? null };
}

/**
 * The webhook of the Evolution API. It has no signature, so the secret header of the instance protects it.
 * A repeated event gives the same state. WARNING: the body holds the token of the instance. Do not log it.
 */
@ApiExcludeController()
@Controller(EVOLUTION_WEBHOOK_PATH)
export class EvolutionWebhookController {
  private readonly logger = getLogger('evolution-webhook');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly senders: WhatsappSenderService,
  ) {}

  @Public()
  @Post()
  @HttpCode(200)
  async receive(
    @Headers(EVOLUTION_WEBHOOK_SECRET_HEADER) secret: string | undefined,
    @Body() body: unknown,
  ): Promise<{ received: true }> {
    const expected = this.config.EVOLUTION_WEBHOOK_SECRET;
    if (!expected || !secret || !constantTimeEqual(secret, expected)) {
      this.logger.warn('evolution webhook refused: wrong secret');
      throw new UnauthenticatedError('Invalid webhook secret');
    }
    const parsed = ConnectionUpdate.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((issue) => issue.path.join('.'));
      this.logger.warn({ issues }, 'evolution webhook ignored: unknown event');
      return { received: true };
    }
    const { instance, data } = parsed.data;
    if (!(await this.senders.applyWebhook(instance, toChange(data)))) {
      this.logger.info({ instance, state: data.state }, 'evolution webhook of an old instance');
    }
    return { received: true };
  }
}
