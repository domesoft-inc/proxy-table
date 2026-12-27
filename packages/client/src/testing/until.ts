// Waiting for something to become true in a test that runs against real sockets.
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Resolves when `condition` holds (a throw counts as "not yet"), or fails after `timeoutMs`.
 *
 * The time is counted on the clock that only goes forward (`performance.now()`), never on the time
 * of day: a computer correcting its clock can put `Date.now()` forward by more than the whole
 * timeout in one step, and the wait then failed at once with nothing having been late.
 */
export async function until(condition: () => boolean, what: string, timeoutMs = 5000): Promise<void> {
  const end = performance.now() + timeoutMs;
  for (;;) {
    try {
      if (condition()) return;
    } catch {
      // Not there yet (no view).
    }
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}
