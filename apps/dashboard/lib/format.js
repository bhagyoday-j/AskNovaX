const dateTimeFormatter = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(value) {
  if (!value) return '—';
  return dateTimeFormatter.format(new Date(value));
}

export function formatTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function relativeTime(value) {
  if (!value) return '—';
  let diff = Date.now() - new Date(value).getTime();
  if (diff < 0) diff = 0;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return formatDate(value);
}

export function formatNumber(value) {
  return new Intl.NumberFormat().format(Number(value) || 0);
}

export function formatMoney(value) {
  const amount = Number(value) || 0;
  const digits = amount > 0 && amount < 1 ? 4 : 2;
  return `$${amount.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

export function shortId(value) {
  if (!value) return '—';
  return String(value).slice(0, 8);
}

export function visitorName(id) {
  if (!id) return 'Visitor';
  const clean = String(id);
  if (clean.length <= 16) return clean;
  return `Visitor ${clean.slice(-6)}`;
}

export const STATUS_LABEL = {
  ai_active: 'AI active',
  human_requested: 'Human requested',
  human_active: 'Human active',
  resolved: 'Resolved',
  waiting_for_human: 'Human requested',
  closed: 'Resolved',
};

export const STATUS_BADGE = {
  ai_active: 'badge-ai',
  human_requested: 'badge-waiting',
  human_active: 'badge-human',
  resolved: 'badge-closed',
  waiting_for_human: 'badge-waiting',
  closed: 'badge-closed',
};

export const DOC_STATUS_BADGE = {
  pending: 'badge-waiting',
  processing: 'badge-waiting',
  ready: 'badge-success',
  failed: 'badge-danger',
  queued: 'badge-waiting',
  done: 'badge-success',
  active: 'badge-success',
  inactive: 'badge-closed',
  suspended: 'badge-danger',
  disabled: 'badge-danger',
};

export function displayStatus(status) {
  return STATUS_LABEL[status] || status || 'Unknown';
}
