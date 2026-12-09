/**
 * Runs the Express API and the Next.js dashboard together for local
 * development, with prefixed output and a single Ctrl+C shutdown.
 */
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const services = [
  { name: 'api', color: '\x1b[36m', args: ['run', 'dev', '--workspace', 'apps/api'] },
  { name: 'web', color: '\x1b[35m', args: ['run', 'dev', '--workspace', 'apps/dashboard'] },
];

const children = [];
let shuttingDown = false;

function prefixLines(name, color, stream) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      process.stdout.write(`${color}[${name}]\x1b[0m ${line}\n`);
    }
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        /* already stopped */
      }
    }
  }
  setTimeout(() => process.exit(code), 150);
}

for (const service of services) {
  const child = spawn(npm, service.args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    env: process.env,
  });
  children.push(child);
  prefixLines(service.name, service.color, child.stdout);
  prefixLines(service.name, service.color, child.stderr);
  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    console.error(`\x1b[31m[${service.name}]\x1b[0m exited (${signal || code}). Stopping all services.`);
    shutdown(code || 1);
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
