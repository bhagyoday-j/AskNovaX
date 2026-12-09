import { config } from '../config.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.env === 'production' ? 'info' : 'debug'] ?? 20;

function serialize(fields) {
  const output = {};
  for (const [key, value] of Object.entries(fields || {})) {
    if (value === undefined) continue;
    if (value instanceof Error) {
      output[key] = { message: value.message, ...(config.isDev ? { stack: value.stack } : {}) };
    } else {
      output[key] = value;
    }
  }
  return output;
}

function write(level, message, fields) {
  if (LEVELS[level] < threshold) return;
  const entry = {
    level,
    time: new Date().toISOString(),
    message,
    ...serialize(fields),
  };
  const line = config.isDev
    ? `[${entry.time}] ${level.toUpperCase()} ${message}${
        Object.keys(entry).length > 3 ? ` ${JSON.stringify(serialize(fields))}` : ''
      }`
    : JSON.stringify(entry);

  if (LEVELS[level] >= LEVELS.error) console.error(line);
  else if (LEVELS[level] >= LEVELS.warn) console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (message, fields) => write('debug', message, fields),
  info: (message, fields) => write('info', message, fields),
  warn: (message, fields) => write('warn', message, fields),
  error: (message, fields) => write('error', message, fields),
};
