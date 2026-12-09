const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || '').replace(/\/+$/, '');
const STORES = { business: 'asknovax:session', platform: 'asknovax:platform' };

export function loginPath(scope = 'business') {
  return scope === 'platform' ? '/super/login' : '/login';
}

function safeRead(scope) {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(window.localStorage.getItem(STORES[scope]) || 'null');
  } catch {
    return null;
  }
}

export const auth = {
  get: safeRead,
  save(scope, session) {
    window.localStorage.setItem(STORES[scope], JSON.stringify({ ...session, savedAt: Date.now() }));
  },
  clear(scope) {
    window.localStorage.removeItem(STORES[scope]);
  },
  token(scope) {
    const session = safeRead(scope);
    return session?.token || '';
  },
  require(scope = 'business') {
    const session = safeRead(scope);
    if (!session?.token) {
      window.location.replace(loginPath(scope));
      return null;
    }
    return session;
  },
  async logout(scope = 'business') {
    const token = auth.token(scope);
    auth.clear(scope);
    if (token) {
      fetch(`${API_BASE}${scope === 'platform' ? '/api/platform/logout' : '/api/admin/logout'}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    window.location.replace(loginPath(scope));
  },
};

/**
 * JSON request against the API. Uses the same-origin Next rewrite by default;
 * set NEXT_PUBLIC_API_BASE to call the API directly instead.
 */
export async function apiRequest(path, options = {}) {
  const scope = options.scope || 'business';
  const headers = { Accept: 'application/json' };
  const token = auth.token(scope);
  if (token) headers.Authorization = `Bearer ${token}`;

  let body;
  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body,
      signal: options.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw Object.assign(new Error('Network error. Check your connection and try again.'), {
      status: 0,
    });
  }

  if (response.status === 401) {
    auth.clear(scope);
    window.location.replace(loginPath(scope));
    throw Object.assign(new Error('Your session expired. Please sign in again.'), { status: 401 });
  }

  let data = null;
  if (response.status !== 204) {
    data = await response.json().catch(() => null);
  }

  if (!response.ok) {
    throw Object.assign(
      new Error(data?.error || `Request failed with status ${response.status}.`),
      { status: response.status, code: data?.code }
    );
  }

  return data;
}

/**
 * Consumes a server-sent event stream with fetch so the dashboard can send its
 * bearer token (EventSource cannot set headers).
 */
export async function apiStream(path, { onEvent, onError, signal, scope = 'business' } = {}) {
  const headers = { Accept: 'text/event-stream' };
  const token = auth.token(scope);
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { headers, signal, cache: 'no-store' });
  } catch (error) {
    if (error.name === 'AbortError') return;
    throw new Error('Live updates are unavailable.');
  }

  if (response.status === 401) {
    auth.clear(scope);
    window.location.replace(loginPath(scope));
    return;
  }

  if (!response.ok || !response.body) {
    const detail = await response.json().catch(() => null);
    throw new Error(detail?.error || 'Live updates are unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const parseFrame = (frame) => {
    let id = null;
    let event = 'message';
    const dataLines = [];
    frame.split(/\r?\n/).forEach((line) => {
      if (line.startsWith(':')) return;
      if (line.startsWith('id:')) id = line.slice(3).trim();
      else if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    });
    if (!dataLines.length) return null;
    try {
      return { id, event, data: JSON.parse(dataLines.join('\n')) };
    } catch {
      return null;
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary;
      while ((boundary = buffer.match(/\r?\n\r?\n/))) {
        const frame = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const parsed = parseFrame(frame);
        if (parsed) onEvent?.(parsed);
      }
    }
  } catch (error) {
    if (error.name !== 'AbortError') onError?.(error);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
}
