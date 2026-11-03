import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  BOTCENTER_ID_HEADER,
  BOTCENTER_SIGNATURE_HEADER,
  BOTCENTER_TIMESTAMP_HEADER,
} from '@personallife/contracts';
import type {
  BotCenterBotCallbackAckResponse,
  BotCenterEligibilityResponse,
  BotCenterWebhookAckResponse,
  BotCenterWebhookEvent,
} from '@personallife/contracts';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';
import {
  BotCenterBotCallbackAckDto,
  BotCenterBotCallbackDto,
  BotCenterEligibilityDto,
  BotCenterEligibilityResponseDto,
  BotCenterWebhookAckDto,
  BotCenterWebhookEventDto,
} from './botcenter.dto';
import { BotCenterWebhooksService } from './botcenter-webhooks.service';
import type { SignatureHeaders } from './botcenter-webhooks.service';

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

function extractSignatureHeaders(request: Request): SignatureHeaders {
  return {
    webhookId: request.header(BOTCENTER_ID_HEADER) ?? undefined,
    timestamp: request.header(BOTCENTER_TIMESTAMP_HEADER) ?? undefined,
    signature: request.header(BOTCENTER_SIGNATURE_HEADER) ?? undefined,
  };
}

function resolveRawBody(request: RequestWithRawBody, parsedBody: unknown): Buffer | string {
  if (request.rawBody !== undefined) {
    return request.rawBody;
  }
  return JSON.stringify(parsedBody);
}

@ApiTags('webhooks')
@Controller(['webhooks/botcenter', 'v1/webhooks/botcenter'])
export class BotCenterWebhooksController {
  constructor(private readonly webhooks: BotCenterWebhooksService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive BotCenter asynchronous webhook events',
    description:
      'Verifies the HMAC-SHA256 signature (`Webhook-Signature`, `Webhook-Timestamp`, `Webhook-Id`) ' +
      'with `BOTCENTER_WEBHOOK_SECRET` and processes `message.received`, `message.status`, ' +
      '`conversation.transitioned`, and `instance.status` events idempotently.',
  })
  @ApiResponse({ status: 200, type: BotCenterWebhookAckDto })
  receiveEvent(
    @Req() request: RequestWithRawBody,
    @Body() body: BotCenterWebhookEventDto,
  ): Promise<BotCenterWebhookAckResponse> {
    return this.webhooks.handleWebhookEvent(
      resolveRawBody(request, body),
      extractSignatureHeaders(request),
      body as unknown as BotCenterWebhookEvent,
    );
  }

  @Public()
  @Post('workout-request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive BotCenter workout-request callback from the WhatsApp bot',
    description:
      'Verifies the HMAC-SHA256 signature with `BOTCENTER_BOT_SIGNING_SECRET` and records a student workout request.',
  })
  @ApiResponse({ status: 200, type: BotCenterBotCallbackAckDto })
  receiveWorkoutRequest(
    @Req() request: RequestWithRawBody,
    @Body() body: BotCenterBotCallbackDto,
  ): Promise<BotCenterBotCallbackAckResponse> {
    return this.webhooks.handleBotCallback(
      'workout-request',
      resolveRawBody(request, body),
      extractSignatureHeaders(request),
      body,
    );
  }

  @Public()
  @Post('schedule-evaluation')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive BotCenter schedule-evaluation callback from the WhatsApp bot',
    description:
      'Verifies the HMAC-SHA256 signature with `BOTCENTER_BOT_SIGNING_SECRET` and records a student evaluation request.',
  })
  @ApiResponse({ status: 200, type: BotCenterBotCallbackAckDto })
  receiveScheduleEvaluation(
    @Req() request: RequestWithRawBody,
    @Body() body: BotCenterBotCallbackDto,
  ): Promise<BotCenterBotCallbackAckResponse> {
    return this.webhooks.handleBotCallback(
      'schedule-evaluation',
      resolveRawBody(request, body),
      extractSignatureHeaders(request),
      body,
    );
  }

  @Public()
  @Post('eligibility')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Evaluate BotCenter contact eligibility for the bot state machine',
    description:
      'Verifies the HMAC-SHA256 signature with `BOTCENTER_BOT_SIGNING_SECRET` and checks whether the contact belongs to an active, non-overdue client of the tenant.',
  })
  @ApiResponse({ status: 200, type: BotCenterEligibilityResponseDto })
  receiveEligibility(
    @Req() request: RequestWithRawBody,
    @Body() body: BotCenterEligibilityDto,
  ): Promise<BotCenterEligibilityResponse> {
    return this.webhooks.handleEligibility(
      resolveRawBody(request, body),
      extractSignatureHeaders(request),
      body,
    );
  }
}
