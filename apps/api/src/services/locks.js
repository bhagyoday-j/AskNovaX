/**
 * Tiny per-key async mutex. Serializes AI generation and human sends for the
 * same conversation so concurrent requests cannot produce conflicting replies
 * or duplicate side effects.
 */
const tails = new Map();

export function withKeyLock(key, run) {
  const previous = tails.get(key) || Promise.resolve();
  const result = previous.then(run, run);
  const tail = result.then(
    () => {},
    () => {}
  );

  tails.set(key, tail);
  tail.finally(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });

  return result;
}

export function lockCount() {
  return tails.size;
}
