'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import BusinessShell from '@/components/BusinessShell';
import StatCard from '@/components/StatCard';
import { SkeletonRows } from '@/components/Loading';
import { useLive } from '@/components/LiveProvider';
import { apiRequest } from '@/lib/api';
import {
  formatMoney,
  formatNumber,
  relativeTime,
  STATUS_BADGE,
  displayStatus,
  visitorName,
} from '@/lib/format';

export default function OverviewPage() {
  const { refreshKey, stats: liveStats } = useLive();
  const [data, setData] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiRequest('/api/admin/stats'), apiRequest('/api/admin/me')])
      .then(([stats, profile]) => {
        if (cancelled) return;
        setData(stats);
        setMe(profile);
        setError('');
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Could not load dashboard statistics.');
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const dashboardData = data || liveStats;
  const stats = dashboardData?.stats || null;
  const recentConversations = dashboardData?.recentConversations || [];
  const unanswered = dashboardData?.unanswered || [];
  const noKnowledge = me && Number(me.counts?.documents || 0) === 0;

  return (
    <BusinessShell
      title="Overview"
      subtitle={me ? `${me.business.name} · ${me.user.email}` : 'Workspace activity'}
    >
      {error ? <div className="error-text">{error}</div> : null}

      {noKnowledge ? (
        <div className="banner-inline" style={{ marginBottom: 18 }}>
          <span aria-hidden="true">◆</span>
          <div>
            <strong>Your knowledge base is empty.</strong> The assistant cannot answer customer
            questions until you add at least one FAQ, text document or PDF.{' '}
            <Link href="/knowledge">Add knowledge →</Link>
          </div>
        </div>
      ) : null}

      {!stats ? (
        <div className="card">
          <SkeletonRows rows={4} />
        </div>
      ) : (
        <>
          <div className="stat-grid">
            <StatCard
              label="Total conversations"
              value={formatNumber(stats.total_conversations)}
              meta={`${formatNumber(stats.conversations_today)} started today`}
            />
            <StatCard
              label="Active conversations"
              value={formatNumber(stats.active_conversations)}
              meta={`${formatNumber(stats.ai_active_conversations)} waiting on AI`}
            />
            <StatCard
              label="AI-handled"
              value={formatNumber(stats.ai_handled_conversations)}
              meta={`${formatNumber(stats.ai_messages)} AI replies`}
            />
            <StatCard
              label="Human-handled"
              value={formatNumber(stats.human_handled_conversations)}
              meta={`${formatNumber(stats.human_messages)} agent replies`}
            />
            <StatCard
              label="Human requested"
              value={formatNumber(stats.waiting_for_human)}
              meta={stats.waiting_for_human > 0 ? 'Needs an agent now' : 'Queue is clear'}
              tone={stats.waiting_for_human > 0 ? 'attention' : ''}
            />
            <StatCard
              label="Unanswered questions"
              value={formatNumber(stats.unanswered_questions)}
              meta={`${formatNumber(stats.unanswered_today)} recorded today`}
              tone={stats.unanswered_questions > 0 ? 'attention' : ''}
            />
            <StatCard
              label="Customer messages"
              value={formatNumber(stats.customer_messages)}
              meta={`${formatNumber(stats.messages_today)} messages today`}
            />
            <StatCard
              label="Estimated AI cost"
              value={formatMoney(stats.estimated_cost)}
              meta={`${formatNumber(stats.ai_tokens)} tokens · estimated`}
              tone="accent"
            />
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Recent conversations</h2>
                  <p>Latest activity across your widget.</p>
                </div>
                <Link className="btn btn-secondary btn-sm" href="/conversations">
                  View all
                </Link>
              </div>

              {recentConversations.length === 0 ? (
                <p className="small muted">No conversations yet. Ask something in the demo widget.</p>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Visitor</th>
                        <th>Status</th>
                        <th>Last message</th>
                        <th>When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentConversations.map((conversation) => (
                        <tr key={conversation.id}>
                          <td className="nowrap">
                            <Link href={`/conversations?id=${conversation.id}`}>
                              {visitorName(conversation.visitorId)}
                            </Link>
                          </td>
                          <td>
                            <span className={`badge ${STATUS_BADGE[conversation.displayStatus] || ''}`}>
                              {displayStatus(conversation.displayStatus)}
                            </span>
                          </td>
                          <td className="clip">{conversation.lastMessage?.content || '—'}</td>
                          <td className="nowrap small muted">{relativeTime(conversation.lastMessageAt)}</td>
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
                  <h2>Unanswered questions</h2>
                  <p>Questions the knowledge base could not cover.</p>
                </div>
                <Link className="btn btn-secondary btn-sm" href="/knowledge">
                  Add knowledge
                </Link>
              </div>

              {unanswered.length === 0 ? (
                <p className="small muted">
                  Nothing outstanding. Every recent question was answered from your knowledge base.
                </p>
              ) : (
                <div className="stack">
                  {unanswered.map((item) => (
                    <div
                      key={item.id}
                      className="row-between"
                      style={{
                        borderBottom: '1px solid #f0f1f5',
                        paddingBottom: 10,
                        alignItems: 'flex-start',
                      }}
                    >
                      <div className="grow">
                        <div style={{ fontSize: 14 }}>{item.question}</div>
                        <div className="small muted" style={{ marginTop: 4 }}>
                          {visitorName(item.visitor_id)} · {relativeTime(item.created_at)}
                        </div>
                      </div>
                      <Link
                        className="btn btn-secondary btn-sm"
                        href={`/conversations?id=${item.conversation_id}`}
                      >
                        Open
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </BusinessShell>
  );
}
