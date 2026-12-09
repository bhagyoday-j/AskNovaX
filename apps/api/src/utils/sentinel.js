/**
 * Streams model text while watching for a sentinel marker such as
 * "[[NO_ANSWER]]". Text before the marker is emitted immediately; the last few
 * characters are held back only while they could still become the marker.
 */
export function createSentinelFilter(marker, onText) {
  let buffer = '';
  let found = false;

  return {
    push(text) {
      if (found || typeof text !== 'string' || text.length === 0) return;
      buffer += text;

      if (buffer.includes(marker)) {
        found = true;
        buffer = '';
        return;
      }

      let hold = 0;
      const longest = Math.min(marker.length - 1, buffer.length);
      for (let length = longest; length > 0; length -= 1) {
        if (marker.startsWith(buffer.slice(-length))) {
          hold = length;
          break;
        }
      }

      if (buffer.length > hold) {
        const emit = buffer.slice(0, buffer.length - hold);
        buffer = buffer.slice(buffer.length - hold);
        if (emit) onText(emit);
      }
    },

    finish() {
      if (found) return { noAnswer: true };
      if (buffer) {
        onText(buffer);
        buffer = '';
      }
      return { noAnswer: false };
    },

    get noAnswer() {
      return found;
    },
  };
}
