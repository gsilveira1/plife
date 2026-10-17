/**
 * Runs `work` and settles no earlier than `minMs` after the start, also on an error.
 * Review S8: a route that must not show if an account exists gives its answer after a fixed floor,
 * so that the time of the answer does not depend on the database work for a known account.
 */
export async function withMinimumDuration<T>(minMs: number, work: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + minMs;
  try {
    return await work();
  } finally {
    const remaining = deadline - Date.now();
    if (remaining > 0) await new Promise<void>((resolve) => setTimeout(resolve, remaining));
  }
}
