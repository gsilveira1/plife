import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client';
import { createRootLogger, serializeError } from './logger';

/** Captures the JSON lines that pino writes. */
function capture(): { stream: Writable; lines: () => Record<string, unknown>[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString('utf8'));
      done();
    },
  });
  return {
    stream,
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

const PERSONAL = 'Maria da Silva';
const PHONE = '+5551999998888';

function validationError(): Prisma.PrismaClientValidationError {
  return new Prisma.PrismaClientValidationError(
    `Invalid \`prisma.client.create()\` invocation:\n{ data: { name: "${PERSONAL}", phone: "${PHONE}", sex: "X" } }\nInvalid value for argument \`sex\``,
    { clientVersion: '7.10.1' },
  );
}

describe('logger err serializer (S6, RC05)', () => {
  it('keeps only the class name of a PrismaClientValidationError, never the message or the stack', () => {
    const { stream, lines } = capture();
    const logger = createRootLogger('info', stream);
    logger.error({ err: validationError(), status: 500 }, 'request failed');
    const [line] = lines();
    const raw = JSON.stringify(line);
    expect(raw).not.toContain(PERSONAL);
    expect(raw).not.toContain(PHONE);
    expect(line?.['err']).toEqual({ type: 'PrismaClientValidationError' });
  });

  it('keeps the class name, the code, and meta.modelName of a known request error', () => {
    const error = new Prisma.PrismaClientKnownRequestError(
      `Unique constraint failed on the fields: (\`phone\`) value ${PHONE}`,
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { modelName: 'Client', target: [PHONE] },
      },
    );
    const serialized = serializeError(error);
    expect(serialized).toEqual({
      type: 'PrismaClientKnownRequestError',
      code: 'P2002',
      meta: { modelName: 'Client' },
    });
    expect(JSON.stringify(serialized)).not.toContain(PHONE);
  });

  it('removes a Prisma error that is the cause of a different error', () => {
    const wrapper = new Error('client anonymization failed', { cause: validationError() });
    const raw = JSON.stringify(serializeError(wrapper));
    expect(raw).toContain('client anonymization failed');
    expect(raw).toContain('PrismaClientValidationError');
    expect(raw).not.toContain(PERSONAL);
    expect(raw).not.toContain(PHONE);
  });

  it('keeps the standard fields of a different error', () => {
    const serialized = serializeError(new TypeError('boom')) as Record<string, unknown>;
    expect(serialized).toMatchObject({ type: 'TypeError', message: 'boom' });
    expect(typeof serialized['stack']).toBe('string');
  });
});
