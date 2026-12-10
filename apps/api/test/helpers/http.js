import { once } from 'node:events';
import express from 'express';

/** Starts a throwaway Express app with one router mounted on an ephemeral port. */
export async function startApi(router, { mount = '/api/widget' } = {}) {
  const app = express();
  app.use(express.json());
  app.use(mount, router);
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    return res.status(Number(error.status) || 500).json({ error: error.message });
  });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    base,
    close: () =>
      new Promise((resolve) => {
        // Undici keeps sockets alive, which would delay server.close().
        server.closeAllConnections?.();
        server.close(resolve);
      }),
  };
}

/** Parses one SSE payload into `{ event, data }` frames, ignoring comments. */
export function parseSse(text) {
  return String(text)
    .split(/\r?\n\r?\n/)
    .map((frame) => {
      let event = 'message';
      const data = [];
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trim());
      }
      if (!data.length) return null;
      return { event, data: JSON.parse(data.join('\n')) };
    })
    .filter(Boolean);
}

/** POSTs a JSON body and drains the response (SSE or plain JSON). */
export async function post(base, path, body, headers = {}) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    frames: parseSse(text),
    json: (() => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    })(),
  };
}
