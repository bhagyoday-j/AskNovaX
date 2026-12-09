/** Normalizes any URL-ish value to a lowercase origin, or null when invalid. */
export function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let candidate = value.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    return new URL(candidate).origin.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Normalizes an allowed-domain entry. Accepts `example.com`, `https://example.com`,
 * `https://example.com:8080` and wildcard subdomains such as `https://*.example.com`.
 * Returns null when the value cannot be used as an origin.
 */
export function normalizeDomainInput(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase().replace(/\/+$/, '');
  if (!trimmed || trimmed.length > 255 || /\s/.test(trimmed)) return null;

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;

  const host = parsed.hostname.toLowerCase();
  const isWildcard = host.startsWith('*.');
  const bareHost = isWildcard ? host.slice(2) : host;
  if (!/^[a-z0-9.-]+$/.test(bareHost) || bareHost.includes('..') || bareHost.startsWith('.')) {
    return null;
  }
  // Require a dotted host (domain or IPv4), but allow local development hosts.
  if (!isWildcard && !bareHost.includes('.') && bareHost !== 'localhost') return null;

  if (!isWildcard) return parsed.origin.toLowerCase();

  const port = parsed.port ? `:${parsed.port}` : '';
  return `${parsed.protocol}//*.${bareHost}${port}`;
}

/** Checks one origin against one allowed-domain pattern (wildcards allowed). */
export function originMatchesPattern(origin, pattern) {
  const normalizedPattern = normalizeDomainInput(pattern);
  if (!normalizedPattern || !origin) return false;

  const match = normalizedPattern.match(/^(https?):\/\/(\*\.)?([^:/]+)(:\d+)?$/);
  if (!match) return false;

  const [, protocol, wildcard, host, port = ''] = match;
  if (wildcard) {
    let parsed;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }
    if (parsed.protocol !== `${protocol}:`) return false;
    if (port && parsed.port !== port.slice(1)) return false;
    const candidate = parsed.hostname.toLowerCase();
    return candidate === host || candidate.endsWith(`.${host}`);
  }

  return normalizeOrigin(origin) === normalizedPattern;
}

/** True when the request origin matches at least one configured domain. */
export function isOriginAllowed(origin, allowedDomains) {
  const normalized = normalizeOrigin(origin);
  if (!normalized || !Array.isArray(allowedDomains)) return false;
  return allowedDomains.some((domain) => originMatchesPattern(normalized, domain));
}
