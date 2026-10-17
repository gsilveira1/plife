import { Catch, HttpException, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { trace } from '@opentelemetry/api';
import type { ProblemDetails } from '@personallife/contracts';
import type { Request, Response } from 'express';
import { ZodValidationException } from 'nestjs-zod';
import { getLogger } from '../../telemetry/logger';
import { DomainError } from './domain-error';
import type { ApiErrorCode } from './domain-error';

const CODE_BY_STATUS: Record<number, ApiErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'VALIDATION_FAILED',
  415: 'VALIDATION_FAILED',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
};

const TITLE_BY_STATUS: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

export interface ProblemOutput {
  status: number;
  body: ProblemDetails & Record<string, unknown>;
  headers: Record<string, string>;
}

interface BodyParserError {
  status?: number;
  statusCode?: number;
  type?: string;
  expose?: boolean;
  message?: string;
}

function currentTraceId(request: Request & { id?: string }): string | undefined {
  const span = trace.getActiveSpan();
  if (span) return span.spanContext().traceId;
  return request.id;
}

/** Pure mapping from an exception to a Problem Details document. Exported for unit tests. */
export function toProblem(
  exception: unknown,
  request: Request & { id?: string },
  production: boolean,
): ProblemOutput {
  const traceId = currentTraceId(request);
  const instance = request.originalUrl ?? request.url;
  const headers: Record<string, string> = {};

  if (exception instanceof DomainError) {
    const retryAfter = exception.extensions['retryAfterSeconds'];
    if (typeof retryAfter === 'number')
      headers['Retry-After'] = String(Math.max(1, Math.ceil(retryAfter)));
    return {
      status: exception.status,
      headers,
      body: {
        type: 'about:blank',
        title: TITLE_BY_STATUS[exception.status] ?? 'Error',
        status: exception.status,
        detail: exception.message,
        code: exception.code,
        instance,
        traceId,
        ...exception.extensions,
      },
    };
  }

  if (exception instanceof ZodValidationException) {
    const zodError = exception.getZodError() as
      { issues?: { path: PropertyKey[]; message: string }[] } | undefined;
    const errors = (zodError?.issues ?? []).map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
    return {
      status: 400,
      headers,
      body: {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'Validation failed',
        code: 'VALIDATION_FAILED',
        errors,
        instance,
        traceId,
      },
    };
  }

  if (exception instanceof ThrottlerException) {
    return {
      status: 429,
      headers,
      body: {
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        detail: 'Rate limit exceeded',
        code: 'RATE_LIMITED',
        instance,
        traceId,
      },
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const response = exception.getResponse();
    const detail =
      typeof response === 'string'
        ? response
        : ((response as { message?: string | string[] }).message ?? exception.message);
    const code: ApiErrorCode =
      CODE_BY_STATUS[status] ?? (status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED');
    return {
      status,
      headers,
      body: {
        type: 'about:blank',
        title: TITLE_BY_STATUS[status] ?? 'Error',
        status,
        detail:
          status >= 500 && production
            ? 'Internal error'
            : Array.isArray(detail)
              ? detail.join('; ')
              : String(detail),
        code,
        instance,
        traceId,
      },
    };
  }

  // Errors raised by the body parser (payload too large, malformed JSON) carry `status` and `type`.
  const parserError = exception as BodyParserError;
  if (
    typeof parserError?.status === 'number' &&
    parserError.status >= 400 &&
    parserError.status < 500 &&
    typeof parserError.type === 'string'
  ) {
    const status = parserError.status;
    return {
      status,
      headers,
      body: {
        type: 'about:blank',
        title: TITLE_BY_STATUS[status] ?? 'Bad Request',
        status,
        detail: parserError.message ?? parserError.type,
        code: CODE_BY_STATUS[status] ?? 'VALIDATION_FAILED',
        instance,
        traceId,
      },
    };
  }

  const message = exception instanceof Error ? exception.message : String(exception);
  return {
    status: 500,
    headers,
    body: {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      detail: production ? 'Internal error' : message,
      code: 'INTERNAL',
      instance,
      traceId,
    },
  };
}

/** Maps every exception to RFC 9457 and logs 5xx with the stack. Never leaks stack traces to the client. */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = getLogger('http');

  constructor(private readonly production: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request & { id?: string }>();
    const response = http.getResponse<Response>();
    const problem = toProblem(exception, request, this.production);

    const logContext = {
      status: problem.status,
      code: problem.body.code,
      method: request.method,
      path: request.path,
      traceId: problem.body.traceId,
    };
    if (problem.status >= 500) {
      this.logger.error({ ...logContext, err: exception }, 'request failed');
    } else if (
      problem.status === HttpStatus.TOO_MANY_REQUESTS ||
      problem.status === HttpStatus.FORBIDDEN ||
      problem.status === HttpStatus.UNAUTHORIZED
    ) {
      this.logger.warn(logContext, 'request rejected');
    } else {
      this.logger.info(logContext, 'request rejected');
    }

    for (const [name, value] of Object.entries(problem.headers)) response.setHeader(name, value);
    response.status(problem.status).type('application/problem+json').send(problem.body);
  }
}
