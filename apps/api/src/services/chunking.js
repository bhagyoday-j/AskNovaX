export function normalizeText(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitOversizedBlock(block, size, overlap) {
  const parts = [];
  let start = 0;
  while (start < block.length) {
    const end = Math.min(start + size, block.length);
    const slice = block.slice(start, end).trim();
    if (slice) parts.push(slice);
    if (end === block.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return parts;
}

function overlapTail(text, overlap) {
  if (!text || overlap <= 0) return '';
  const tail = text.slice(-overlap);
  const firstSpace = tail.search(/\s/);
  return firstSpace > 0 ? tail.slice(firstSpace + 1) : tail;
}

/**
 * Splits document text into chunks of roughly `size` characters with `overlap`
 * characters of context carried into the next chunk. Paragraphs are kept
 * together where possible so citations stay readable.
 */
export function chunkText(raw, { size = 900, overlap = 150 } = {}) {
  const text = normalizeText(raw);
  if (!text) return [];
  if (text.length <= size) return [text];

  const blocks = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    if (trimmed.length <= size) {
      blocks.push(trimmed);
    } else {
      blocks.push(...splitOversizedBlock(trimmed, size, overlap));
    }
  }

  const chunks = [];
  let current = '';

  for (const block of blocks) {
    const separator = current ? '\n\n' : '';
    if (current && current.length + separator.length + block.length > size) {
      chunks.push(current.trim());
      let carry = overlapTail(current, overlap);
      // Do not let the overlap push a full-size block far past the chunk size.
      if (carry.length + block.length + 2 > size) carry = '';
      current = carry ? `${carry}\n\n${block}` : block;
      continue;
    }
    current = `${current}${separator}${block}`;
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.filter((chunk) => chunk.length > 0);
}
