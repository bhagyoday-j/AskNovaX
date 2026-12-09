'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import PlatformShell from '@/components/PlatformShell';
import StatCard from '@/components/StatCard';
import { SkeletonRows } from '@/components/Loading';
import { apiRequest } from '@/lib/api';
import {
  displayStatus,
  DOC_STATUS_BADGE,
  formatMoney,
  formatNumber,
  relativeTime,
} from '@/lib/format';

export default function PlatformOverviewPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const stats = await apiRequest('/api/platform/stats', { scope: 'platform' });
      setData(stats);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load platform statistics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 30000);
    return () => clearInterval(interval);
  }, [load]);

  return (
    <PlatformShell
      title="Platform overview"
      subtitle="All businesses, usage and activity across AskNovaX."
      actions={
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh
        </button>
      }
    >
      {error ? <div className="error-text">{error}</div> : null}

      {!data ? (
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      ) : (
        <>
          <div className="stat-grid">
            <StatCard
              label="Businesses"
              value={formatNumber(data.businesses.total)}
              meta={`${formatNumber(data.businesses.active)} active · ${formatNumber(
                data.businesses.suspended
              )} suspended · ${formatNumber(data.businesses.inactive)} inactive`}
            />
            <StatCard
              label="New businesses (7d)"
              value={formatNumber(data.businesses.new_last_7_days)}
              meta="Registrations this week"
            />
            <StatCard
              label="Platform users"
              value={formatNumber(data.users.total)}
              meta={`${formatNumber(data.users.business_users)} business · ${formatNumber(
                data.users.super_admins
              )} super admin`}
            />
            <StatCard
              label="Conversations"
              value={formatNumber(data.conversations.total)}
              meta={`${formatNumber(data.conversations.active)} active · ${formatNumber(
                data.conversations.waiting_for_human
              )} awaiting human`}
              tone={data.conversations.waiting_for_human > 0 ? 'attention' : ''}
            />
            <StatCard
              label="Messages"
              value={formatNumber(data.messages.total)}
              meta={`${formatNumber(data.messages.customer_messages)} customer · ${formatNumber(
                data.messages.ai_responses
              )} AI · ${formatNumber(data.messages.human_responses)} human`}
            />
            <StatCard
              label="Tokens"
              value={formatNumber(data.usage.totalTokens)}
              meta={`${formatNumber(data.usage.promptTokens)} prompt · ${formatNumber(
                data.usage.completionTokens
              )} completion`}
            />
            <StatCard
              label="Estimated AI spend"
              value={formatMoney(data.usage.estimatedCost)}
              meta={`${formatMoney(data.usage.costToday)} today · ${formatNumber(
                data.usage.aiRequests
              )} AI requests`}
              tone="accent"
            />
            <StatCard
              label="Today's activity"
              value={formatNumber(data.messages.today)}
              meta={`${formatNumber(data.conversations.today)} conversations started today`}
            />
          </div>

          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Recent businesses</h2>
                  <p>Newest workspaces on the platform.</p>
                </div>
                <Link className="btn btn-secondary btn-sm" href="/super/businesses">
                  Manage
                </Link>
              </div>

              {data.recentBusinesses.length === 0 ? (
                <p className="small muted">No businesses registered yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Business</th>
                        <th>Status</th>
                        <th className="num">Users</th>
                        <th className="num">Conversations</th>
                        <th>Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentBusinesses.map((business) => (
                        <tr key={business.id}>
                          <td>
                            <Link href={`/super/businesses?id=${business.id}`}>{business.name}</Link>
                          </td>
                          <td>
                            <span className={`badge ${DOC_STATUS_BADGE[business.status] || ''}`}>
                              {detailLabel(business.status)}
                            </span>
                          </td>
                          <td className="num">{formatNumber(business.users)}</td>
                          <td className="num">{formatNumber(business.conversations)}</td>
                          <td className="small muted nowrap">{relativeTime(business.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Recent platform activity</h2>
                  <p>Audited super admin and registration events.</p>
                </div>
                <Link className="btn btn-secondary btn-sm" href="/super/activity">
                  Full log
                </Link>
              </div>

              {data.activity.length === 0 ? (
                <p className="small muted">No audited activity yet.</p>
              ) : (
                <div className="stack">
                  {data.activity.slice(0, 8).map((item) => (
                    <div
                      key={item.id}
                      style={{ borderBottom: '1px solid #f0f1f5', paddingBottom: 8 }}
                    >
                      <div style={{ fontSize: 13.5 }}>
                        <span className="mono">{item.action}</span>
                      </div>
                      <div className="small muted">
                        {item.actor_email || 'system'}
                        {item.business_name ? ` · ${item.business_name}` : ''} ·{' '}
                        {relativeTime(item.created_at)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="section-title">
            <h2>Top businesses by estimated AI spend</h2>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th className="num">AI requests</th>
                  <th className="num">Tokens</th>
                  <th className="num">Estimated cost</th>
                </tr>
              </thead>
              <tbody>
                {data.topBusinesses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      No AI usage recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.topBusinesses.map((business) => (
                    <tr key={business.id}>
                      <td>
                        <Link href={`/super/businesses?id=${business.id}`}>{business.name}</Link>
                      </td>
                      <td className="num">{formatNumber(business.requests)}</td>
                      <td className="num">{formatNumber(business.tokens)}</td>
                      <td className="num">{formatMoney(business.cost)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <p className="help" style={{ marginTop: 14 }}>
            Costs are estimates calculated from recorded token usage and configured rates. Provider
            invoices remain the source of truth. Rates: prompt ${data.rates.promptPer1M}/1M,
            completion ${data.rates.completionPer1M}/1M.
          </p>
        </>
      )}
    </PlatformShell>
  );
}

function detailLabel(status) {
  if (status === 'active') return 'Active';
  if (status === 'inactive') return 'Inactive';
  if (status === 'suspended') return 'Suspended';
  return displayStatus(status);
}
