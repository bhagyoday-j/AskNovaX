'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import PlatformShell from '@/components/PlatformShell';
import Modal from '@/components/Modal';
import { SkeletonRows } from '@/components/Loading';
import { useToast } from '@/components/ToastProvider';
import { apiRequest } from '@/lib/api';
import {
  DOC_STATUS_BADGE,
  formatDateTime,
  formatMoney,
  formatNumber,
  relativeTime,
  STATUS_BADGE,
  visitorName,
} from '@/lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'suspended', label: 'Suspended' },
];

const NEXT_ACTION = {
  active: { status: 'suspended', label: 'Suspend', variant: 'btn-danger' },
  suspended: { status: 'active', label: 'Activate', variant: 'btn' },
  inactive: { status: 'active', label: 'Activate', variant: 'btn' },
};

function BusinessesView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const detailId = searchParams.get('id') || '';

  const [filters, setFilters] = useState({ q: '', status: '', page: 1 });
  const [searchInput, setSearchInput] = useState('');
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [statusModal, setStatusModal] = useState(null);
  const [statusReason, setStatusReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.q === searchInput ? current : { ...current, q: searchInput, page: 1 }
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(filters.page), pageSize: '20' });
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);

    setLoading(true);
    try {
      const data = await apiRequest(`/api/platform/businesses?${params}`, { scope: 'platform' });
      setList(data);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load businesses.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = useCallback(
    async (id) => {
      if (!id) return;
      setDetailLoading(true);
      setDetail({});
      try {
        const data = await apiRequest(`/api/platform/businesses/${id}`, { scope: 'platform' });
        setDetail(data);
      } catch (loadError) {
        toast(loadError.message, 'error');
        setDetail(null);
      } finally {
        setDetailLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (detailId) openDetail(detailId);
  }, [detailId, openDetail]);

  function closeDetail() {
    setDetail(null);
    if (detailId) router.replace('/super/businesses');
  }

  async function applyStatus() {
    if (!statusModal) return;
    setBusy(true);
    try {
      await apiRequest(`/api/platform/businesses/${statusModal.business.id}/status`, {
        method: 'POST',
        scope: 'platform',
        body: { status: statusModal.status, reason: statusReason },
      });
      toast(`Business marked ${statusModal.status}.`, 'info');
      setStatusModal(null);
      setStatusReason('');
      await load();
      if (detail?.business?.id === statusModal.business.id) {
        await openDetail(statusModal.business.id);
      }
    } catch (requestError) {
      toast(requestError.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const pagination = list?.pagination;

  return (
    <PlatformShell
      title="Businesses"
      subtitle="View, search and control every workspace on the platform."
      actions={
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh
        </button>
      }
    >
      {error ? <div className="error-text">{error}</div> : null}

      <div className="toolbar">
        <div className="search">
          <input
            className="input"
            type="search"
            placeholder="Search business name or contact email…"
            aria-label="Search businesses"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
          />
        </div>
        <select
          className="select"
          aria-label="Filter by status"
          value={filters.status}
          onChange={(event) =>
            setFilters((current) => ({ ...current, status: event.target.value, page: 1 }))
          }
        >
          {STATUS_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {loading && !list ? (
        <div className="card">
          <SkeletonRows rows={6} />
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Status</th>
                  <th className="num">Users</th>
                  <th className="num">Conversations</th>
                  <th className="num">Messages</th>
                  <th className="num">Tokens</th>
                  <th className="num">Est. cost</th>
                  <th>Last activity</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {list?.businesses.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="muted">
                      No businesses match this search.
                    </td>
                  </tr>
                ) : (
                  list?.businesses.map((business) => (
                    <tr key={business.id}>
                      <td>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: 0, fontWeight: 600, textAlign: 'left' }}
                          onClick={() => openDetail(business.id)}
                        >
                          {business.name}
                        </button>
                        <div className="small muted">{business.contactEmail || '—'}</div>
                      </td>
                      <td>
                        <span className={`badge ${DOC_STATUS_BADGE[business.status] || ''}`}>
                          {business.status}
                        </span>
                      </td>
                      <td className="num">{formatNumber(business.users)}</td>
                      <td className="num">{formatNumber(business.conversations)}</td>
                      <td className="num">{formatNumber(business.messages)}</td>
                      <td className="num">{formatNumber(business.tokens)}</td>
                      <td className="num">{formatMoney(business.cost)}</td>
                      <td className="small muted nowrap">{relativeTime(business.lastActivityAt)}</td>
                      <td>
                        <div className="actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openDetail(business.id)}
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${NEXT_ACTION[business.status]?.variant || 'btn-secondary'}`}
                            onClick={() =>
                              setStatusModal({
                                business,
                                status: NEXT_ACTION[business.status]?.status || 'active',
                              })
                            }
                          >
                            {NEXT_ACTION[business.status]?.label || 'Activate'}
                          </button>
                          {business.status !== 'inactive' ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setStatusModal({ business, status: 'inactive' })}
                            >
                              Deactivate
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {pagination ? (
            <div className="pager" style={{ border: 0 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pagination.page <= 1}
                onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} businesses
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
              >
                Next
              </button>
            </div>
          ) : null}
        </>
      )}

      <Modal
        open={Boolean(detail)}
        wide
        title={detail?.business?.name || 'Business details'}
        subtitle={detail?.business ? `Workspace ${detail.business.id}` : 'Loading…'}
        onClose={closeDetail}
        actions={[{ label: 'Close', onClick: closeDetail }]}
      >
        {detailLoading || !detail?.business ? (
          <SkeletonRows rows={6} />
        ) : (
          <>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div className="row">
                <span className={`badge ${DOC_STATUS_BADGE[detail.business.status] || ''}`}>
                  {detail.business.status}
                </span>
                <span className="small muted">
                  Created {formatDateTime(detail.business.createdAt)}
                </span>
              </div>
              <div className="row">
                {detail.business.contactEmail ? (
                  <span className="small muted">{detail.business.contactEmail}</span>
                ) : null}
              </div>
            </div>

            {detail.business.suspendedReason ? (
              <div className="banner-inline danger" style={{ marginBottom: 14 }}>
                <strong>Suspended:</strong> {detail.business.suspendedReason}
              </div>
            ) : null}

            <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0,1fr))' }}>
              <div className="stat">
                <span className="label">Conversations</span>
                <span className="value">{formatNumber(detail.counts.conversations)}</span>
                <span className="meta">{formatNumber(detail.counts.active_conversations)} active</span>
              </div>
              <div className="stat">
                <span className="label">Messages</span>
                <span className="value">{formatNumber(detail.counts.messages)}</span>
                <span className="meta">{formatNumber(detail.counts.unanswered)} unanswered</span>
              </div>
              <div className="stat">
                <span className="label">Tokens</span>
                <span className="value">{formatNumber(detail.usage.usage.totalTokens)}</span>
                <span className="meta">{formatNumber(detail.usage.usage.aiRequests)} AI requests</span>
              </div>
              <div className="stat">
                <span className="label">Est. cost</span>
                <span className="value">{formatMoney(detail.usage.usage.estimatedCost)}</span>
                <span className="meta">Estimated</span>
              </div>
            </div>

            <div className="grid-2">
              <div>
                <h3 style={{ fontSize: 15, marginBottom: 8 }}>Widget</h3>
                <div className="small muted">Widget key</div>
                <div className="mono" style={{ marginBottom: 10 }}>
                  {detail.business.widgetKey || 'not configured'}
                </div>
                <div className="small muted">Greeting</div>
                <p className="small">{detail.business.greeting || '—'}</p>
                <div className="small muted" style={{ marginBottom: 4 }}>
                  Allowed domains
                </div>
                {detail.allowedDomains.length === 0 ? (
                  <p className="small muted">No domains configured — widget requests are rejected.</p>
                ) : (
                  <div className="inline-list">
                    {detail.allowedDomains.map((domain) => (
                      <span key={domain.id} className="chip-domain">
                        {domain.domain}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 style={{ fontSize: 15, marginBottom: 8 }}>Users</h3>
                <div className="table-wrap">
                  <table className="table" style={{ minWidth: 300 }}>
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Status</th>
                        <th>Last login</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.users.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="muted">
                            No users.
                          </td>
                        </tr>
                      ) : (
                        detail.users.map((user) => (
                          <tr key={user.id}>
                            <td className="small">{user.email}</td>
                            <td>
                              <span className={`badge ${DOC_STATUS_BADGE[user.status] || ''}`}>
                                {user.status}
                              </span>
                            </td>
                            <td className="small muted nowrap">{relativeTime(user.last_login_at)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="section-title" style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 15 }}>Recent conversations</h3>
            </div>
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>Visitor</th>
                    <th>Status</th>
                    <th>Last activity</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.recentConversations.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="muted">
                        No conversations yet.
                      </td>
                    </tr>
                  ) : (
                    detail.recentConversations.map((conversation) => (
                      <tr key={conversation.id}>
                        <td>{visitorName(conversation.visitor_id)}</td>
                        <td>
                          <span className={`badge ${STATUS_BADGE[conversation.status] || ''}`}>
                            {conversation.status}
                          </span>
                        </td>
                        <td className="small muted nowrap">
                          {relativeTime(conversation.last_message_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="section-title" style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 15 }}>Recent audit events</h3>
            </div>
            {detail.audit.length === 0 ? (
              <p className="small muted">No audit events for this business.</p>
            ) : (
              <div className="stack">
                {detail.audit.map((item) => (
                  <div key={item.id} className="small">
                    <span className="mono">{item.action}</span>{' '}
                    <span className="muted">
                      · {item.actor_email || 'system'} · {relativeTime(item.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Modal>

      <Modal
        open={Boolean(statusModal)}
        title={
          statusModal
            ? `${statusModal.status === 'suspended' ? 'Suspend' : statusModal.status === 'inactive' ? 'Deactivate' : 'Activate'} ${
                statusModal.business.name
              }?`
            : ''
        }
        onClose={() => setStatusModal(null)}
        actions={[
          { label: 'Cancel', onClick: () => setStatusModal(null) },
          {
            label: busy ? 'Applying…' : 'Confirm',
            variant: statusModal?.status === 'suspended' ? 'btn-danger' : 'btn',
            disabled: busy,
            onClick: applyStatus,
          },
        ]}
      >
        <p>
          {statusModal?.status === 'suspended'
            ? 'Suspending blocks admin sign-in and widget replies for this business immediately.'
            : statusModal?.status === 'inactive'
              ? 'Deactivating blocks dashboard access and widget replies until reactivated.'
              : 'Activating restores dashboard access and widget replies.'}
        </p>
        {statusModal?.status === 'suspended' ? (
          <div className="field">
            <label htmlFor="suspend-reason">Reason (optional, visible to platform team)</label>
            <textarea
              className="textarea"
              id="suspend-reason"
              maxLength={300}
              value={statusReason}
              onChange={(event) => setStatusReason(event.target.value)}
            />
          </div>
        ) : null}
      </Modal>
    </PlatformShell>
  );
}

export default function BusinessesPage() {
  return (
    <Suspense fallback={<div className="loading-screen">Loading businesses…</div>}>
      <BusinessesView />
    </Suspense>
  );
}
