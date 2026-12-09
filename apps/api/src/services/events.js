import { config } from '../config.js';

/**
 * In-process pub/sub used by the admin dashboard and the widget for live
 * updates. Events are scoped to one business, so subscribers can never observe
 * another tenant's traffic. A short ring buffer supports reconnect replay.
 */
const MAX_BUFFER = 250;
const channels = new Map();
let totalSubscribers = 0;

function channel(businessId) {
  let entry = channels.get(businessId);
  if (!entry) {
    entry = { seq: 0, buffer: [], subscribers: new Set(), lastUsed: Date.now() };
    channels.set(businessId, entry);
  }
  return entry;
}

/** Publishes an event to every subscriber of a business. */
export function publish(businessId, event, data = {}) {
  const entry = channel(businessId);
  entry.seq += 1;
  entry.lastUsed = Date.now();

  const payload = {
    id: entry.seq,
    event,
    data,
    conversationId: data?.conversationId || null,
    at: new Date().toISOString(),
  };

  entry.buffer.push(payload);
  if (entry.buffer.length > MAX_BUFFER) entry.buffer.shift();

  for (const subscriber of entry.subscribers) {
    try {
      subscriber(payload);
    } catch (error) {
      // A broken client must never break other subscribers.
      entry.subscribers.delete(subscriber);
      totalSubscribers = Math.max(0, totalSubscribers - 1);
    }
  }

  return payload;
}

/** Subscribes to a business event stream. Returns null when the server is full. */
export function subscribe(businessId, handler) {
  if (totalSubscribers >= config.security.sseMaxClients) return null;

  const entry = channel(businessId);
  entry.subscribers.add(handler);
  entry.lastUsed = Date.now();
  totalSubscribers += 1;

  return () => {
    if (entry.subscribers.delete(handler)) {
      totalSubscribers = Math.max(0, totalSubscribers - 1);
    }
  };
}

/** Events published after `since` for reconnect replay (bounded by the buffer). */
export function replay(businessId, since) {
  const entry = channels.get(businessId);
  if (!entry || !Number.isFinite(since)) return [];
  return entry.buffer.filter((item) => item.id > since);
}

export function currentEventId(businessId) {
  return channels.get(businessId)?.seq || 0;
}

export function eventStats() {
  let buffered = 0;
  for (const entry of channels.values()) buffered += entry.buffer.length;
  return { channels: channels.size, subscribers: totalSubscribers, buffered };
}

/** Drops stale, unused channels so long-running processes stay bounded. */
export function sweepEvents(maxIdleMs = 30 * 60 * 1000) {
  const now = Date.now();
  for (const [businessId, entry] of channels) {
    if (entry.subscribers.size === 0 && now - entry.lastUsed > maxIdleMs) {
      channels.delete(businessId);
    }
  }
}

/** Ends all streams during graceful shutdown. */
export function shutdownEvents() {
  for (const entry of channels.values()) {
    for (const subscriber of entry.subscribers) {
      try {
        subscriber({ id: entry.seq, event: 'shutdown', data: {}, at: new Date().toISOString() });
      } catch {
        /* ignore */
      }
    }
    entry.subscribers.clear();
  }
  channels.clear();
  totalSubscribers = 0;
}
