export const MAX_BACKOFF_MS = 300_000;

/**
 * Exponential backoff with equal jitter: half of the delay is fixed and half
 * random, so retries spread out without ever firing almost immediately.
 */
export function computeBackoffMs(
  attemptNumber: number,
  baseMs: number,
  random: () => number = Math.random,
): number {
  const exponential = Math.min(
    MAX_BACKOFF_MS,
    baseMs * 2 ** Math.max(0, attemptNumber - 1),
  );
  return Math.round(exponential / 2 + random() * (exponential / 2));
}
