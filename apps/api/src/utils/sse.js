export function openSse(res) {
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
}

/** Sends one SSE event. Supplying an id lets EventSource resume with Last-Event-ID. */
export function sendSse(res, event, data, id) {
  if (res.writableEnded || res.destroyed) return;
  const idLine = id === undefined || id === null ? '' : `id: ${id}\n`;
  res.write(`${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function sseHeartbeat(res) {
  if (res.writableEnded || res.destroyed) return;
  res.write(': ping\n\n');
}

/** Sends one raw SSE frame (used for replayed events that already have ids). */
export function sendSseRaw(res, id, event, data) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}
