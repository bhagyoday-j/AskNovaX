'use client';

import { useCallback, useEffect, useState } from 'react';
import PlatformShell from '@/components/PlatformShell';
import { SkeletonRows } from '@/components/Loading';
import { apiRequest } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';

export default function ActivityPage() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await apiRequest(`/api/platform/audit?page=${page}&pageSize=25`, {
        scope: 'platform',
      });
      setData(result);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load the audit log.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <PlatformShell
      title="Activity log"
      subtitle="Immutable platform actions recorded in platform_audit_logs."
      actions={
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh
        </button>
      }
    >
      {error ? <div className="error-text">{error}</div> : null}

      {loading && !data ? (
        <div className="card">
          <SkeletonRows rows={6} />
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Business</th>
                  <th>Details</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {data?.activity.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No audit events yet.
                    </td>
                  </tr>
                ) : (
                  data?.activity.map((item) => (
                    <tr key={item.id}>
                      <td className="mono">{item.action}</td>
                      <td className="small">{item.actor_email || 'system'}</td>
                      <td className="small">{item.business_name || '—'}</td>
                      <td className="small muted clip" title={JSON.stringify(item.metadata)}>
                        {item.metadata && Object.keys(item.metadata).length
                          ? JSON.stringify(item.metadata)
                          : '—'}
                      </td>
                      <td className="small muted nowrap">{formatDateTime(item.created_at)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {data?.pagination ? (
            <div className="pager" style={{ border: 0 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={data.pagination.page <= 1}
                onClick={() => setPage((current) => current - 1)}
              >
                Previous
              </button>
              <span>
                Page {data.pagination.page} of {data.pagination.totalPages} ·{' '}
                {formatNumber(data.pagination.total)} events
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={data.pagination.page >= data.pagination.totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </button>
            </div>
          ) : null}
        </>
      )}
    </PlatformShell>
  );
}
