/** Long enough to catch a double tap, short enough that nobody waits for it. */
export const DOUBLE_TAP_MS = 450;

/**
 * Buying changes what a button does. A fast second tap would hit the new
 * action, such as the next tier or Remove, that the player never read.
 */
export function createTapGuard(clock: () => number = () => performance.now()) {
  let last = '', until = -Infinity;
  return {
    bought(id: string) { last = id; until = clock() + DOUBLE_TAP_MS; },
    tooSoon: (id: string) => id === last && clock() < until,
  };
}
