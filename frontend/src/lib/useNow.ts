import { useSyncExternalStore } from "react";

/**
 * The current time, updated every second, for text such as "(9 s ago)".
 *
 * Returns null during server rendering and hydration: the server's clock is not
 * the browser's, so time-dependent text is only rendered in the browser (no
 * hydration mismatch). All components share one timer.
 */
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((notify) => notify());
    }, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export function useNow(): Date | null {
  const ms = useSyncExternalStore(
    subscribe,
    () => now,
    () => null,
  );
  return ms === null ? null : new Date(ms);
}
