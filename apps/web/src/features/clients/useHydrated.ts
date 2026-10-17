import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/**
 * False until React runs on the client. A form keeps its submit button disabled until then, so a tap on
 * server-rendered HTML never submits without the validation (the islands are `client:only`, but the rule
 * holds for any future prerendered form).
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
