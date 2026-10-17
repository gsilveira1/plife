/**
 * Retry classification of the job runner (CLAUDE.md 1.D). Only the errors in these lists are retried:
 * lost connections, pool and transaction timeouts, serialization failures, and deadlocks. All other errors
 * are permanent: the runner sends the job to the dead-letter queue at once, with a log and a metric.
 */
const TRANSIENT_PRISMA_CODES = new Set([
  'P1001', // The database server cannot be reached.
  'P1002', // The database server timed out.
  'P1008', // The operation timed out.
  'P1017', // The server closed the connection.
  'P2024', // Timeout when the pool gives a connection.
  'P2028', // Transaction API error (for example, the transaction did not start in time).
  'P2034', // Write conflict or deadlock; retry the transaction.
]);

const TRANSIENT_PG_CODES = new Set([
  '40001', // serialization_failure
  '40P01', // deadlock_detected
  '55P03', // lock_not_available
  '57014', // query_canceled (statement timeout)
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '53300', // too_many_connections
  '08000', // connection_exception
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08003', // connection_does_not_exist
  '08006', // connection_failure
]);

const TRANSIENT_NODE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'EAI_AGAIN',
]);

/** An error that the job code throws when a retry can help. */
export class TransientJobError extends Error {
  override readonly name = 'TransientJobError';
  readonly transient = true;
}

/** Some targets of a child job failed with permanent errors. The other targets completed. */
export class PartialJobFailureError extends Error {
  override readonly name = 'PartialJobFailureError';
  constructor(
    readonly failed: number,
    readonly total: number,
  ) {
    super(`${failed} of ${total} items failed with a permanent error`);
  }
}

/** Collects each `code`, `originalCode`, and `sqlState` of the error, its causes, and its metadata. */
export function errorCodes(error: unknown, depth = 0): string[] {
  if (depth > 5 || error === null || typeof error !== 'object') return [];
  const record = error as Record<string, unknown>;
  const codes: string[] = [];
  for (const key of ['code', 'originalCode', 'sqlState']) {
    const value = record[key];
    if (typeof value === 'string') codes.push(value);
  }
  for (const key of ['cause', 'meta', 'driverAdapterError']) {
    if (key in record) codes.push(...errorCodes(record[key], depth + 1));
  }
  return codes;
}

export type ErrorClass = 'transient' | 'permanent';

export function classifyError(error: unknown): ErrorClass {
  if (error instanceof TransientJobError) return 'transient';
  const transient = errorCodes(error).some(
    (code) =>
      TRANSIENT_PRISMA_CODES.has(code) ||
      TRANSIENT_PG_CODES.has(code) ||
      TRANSIENT_NODE_CODES.has(code),
  );
  return transient ? 'transient' : 'permanent';
}

/**
 * The fields of an error that the logs and the job output can keep: the class name and the codes.
 * The message is not kept, because a database message can contain personal data (RC05).
 */
export function errorSummary(error: unknown): { errorName: string; errorCodes: string[] } {
  const errorName = error instanceof Error ? error.name : typeof error;
  return { errorName, errorCodes: [...new Set(errorCodes(error))] };
}
