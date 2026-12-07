export function normalizeOrigin(value) {
  if (!value) return null;
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return null;
  }
}

export function isOriginAllowed(origin, allowedDomains) {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  return allowedDomains.some((domain) => normalizeOrigin(domain) === normalized);
}
