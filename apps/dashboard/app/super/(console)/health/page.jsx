'use client';

import { useCallback, useEffect, useState } from 'react';
import PlatformShell from '@/components/PlatformShell';
import StatCard from '@/components/StatCard';
import { SkeletonRows } from '@/components/Loading';
import { auth } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || '').replace(/\/+$/, '');

export default function HealthPage() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/platform/health`, {
        headers: { Authorization: `Bearer ${auth.token('platform')}` },
        cache: 'no-store',
      });
      const data = await response.json().catch(() => null);
      if (data) setHealth(data);
      setError(response.ok ? '' : data?.error || 'The platform reports a degraded state.');
      setCheckedAt(new Date());
    } catch {
      setError('Could not reach the API health endpoint.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 15000);
    return () => clearInterval(interval);
  }, [load]);

  const healthy = health?.database?.ok;

  return (
    <PlatformShell
      title="System health"
      subtitle="Database, AI provider, embeddings and ingestion queue status."
      actions={
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Check now
        </button>
      }
    >
      {error ? <div className="banner-inline danger" style={{ marginBottom: 16 }}>{error}</div> : null}

      {loading && !health ? (
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      ) : health ? (
        <>
          <div className="banner-inline info" style={{ marginBottom: 18 }}>
            <span aria-hidden="true">{healthy ? '✓' : '!'}</span>
            <div>
              <strong>{healthy ? 'All core services are responding.' : 'Database checks are failing.'}</strong>
              <div className="small" style={{ marginTop: 4 }}>
                Last checked {checkedAt ? formatDateTime(checkedAt) : '—'} · node {health.node} ·
                uptime {formatDuration(health.uptimeSeconds)}
              </div>
            </div>
          </div>

          <div className="stat-grid">
            <StatCard
              label="Database"
              value={healthy ? 'Up' : 'Down'}
              meta={`${health.database.latencyMs} ms · ${formatNumber(health.database.migrations)} migrations`}
              tone={healthy ? '' : 'attention'}
            />
            <StatCard
              label="LLM provider"
              value={health.llm.configured ? 'Configured' : 'Missing key'}
              meta={health.llm.model}
              tone={health.llm.configured ? '' : 'attention'}
            />
            <StatCard label="Embeddings" value={health.embeddings.model} meta={`${health.embeddings.dimensions} dimensions`} />
            <StatCard
              label="Ingestion queue"
              value={formatNumber(health.ingestion.queued)}
              meta={`${formatNumber(health.ingestion.processing)} processing · ${formatNumber(
                health.ingestion.failed
              )} failed`}
            />
            <StatCard label="Memory (RSS)" value={`${formatNumber(health.memory.rssMb)} MB`} meta={`${formatNumber(health.memory.heapUsedMb)} MB heap used`} />
            <StatCard label="API version" value={health.version} meta={`Node ${health.node}`} />
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h2>Configuration snapshot</h2>
                <p>Values are read from the API process environment; secrets are never returned.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  <tr>
                    <td className="small muted">LLM base URL</td>
                    <td className="mono">{health.llm.baseUrl}</td>
                  </tr>
                  <tr>
                    <td className="small muted">LLM model</td>
                    <td className="mono">{health.llm.model}</td>
                  </tr>
                  <tr>
                    <td className="small muted">Embedding model</td>
                    <td className="mono">{health.embeddings.model}</td>
                  </tr>
                  <tr>
                    <td className="small muted">Schema migrations applied</td>
                    <td>{formatNumber(health.database.migrations)}</td>
                  </tr>
                  <tr>
                    <td className="small muted">Failed ingestion jobs</td>
                    <td>{formatNumber(health.ingestion.failed)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </PlatformShell>
  );
}

function formatDuration(seconds) {
  const total = Number(seconds) || 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${total % 60}s`;
  return `${total}s`;
}
