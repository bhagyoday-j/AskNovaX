'use client';

import { useEffect, useState } from 'react';
import BusinessShell from '@/components/BusinessShell';
import StatCard from '@/components/StatCard';
import { SkeletonRows } from '@/components/Loading';
import { useLive } from '@/components/LiveProvider';
import { apiRequest } from '@/lib/api';
import { formatMoney, formatNumber } from '@/lib/format';

export default function AnalyticsPage() {
  const { refreshKey } = useLive();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiRequest('/api/admin/analytics')
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError('');
        }
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message || 'Could not load analytics.');
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const totals = data?.totals;
  const daily = data?.daily || [];
  const maxMessages = Math.max(1, ...daily.map((day) => Number(day.customer_messages) || 0));

  return (
    <BusinessShell
      title="Usage & analytics"
      subtitle="Real message, token and estimated cost records from your workspace."
    >
      {error ? <div className="error-text">{error}</div> : null}

      {!totals ? (
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      ) : (
        <>
          <div className="stat-grid">
            <StatCard
              label="AI responses"
              value={formatNumber(totals.ai_responses)}
              meta={`${formatNumber(totals.aiRequests)} provider requests`}
            />
            <StatCard
              label="Human responses"
              value={formatNumber(totals.human_responses)}
              meta={`${formatNumber(totals.human_handled)} conversations handled by agents`}
            />
            <StatCard
              label="Customer messages"
              value={formatNumber(totals.customer_messages)}
              meta={`${formatNumber(totals.total_messages)} messages total`}
            />
            <StatCard
              label="Total tokens"
              value={formatNumber(totals.totalTokens)}
              meta={`${formatNumber(totals.promptTokens)} prompt · ${formatNumber(
                totals.completionTokens
              )} completion`}
            />
            <StatCard
              label="Estimated spend"
              value={formatMoney(totals.estimatedCost)}
              meta={`${formatMoney(totals.costToday)} today · estimated`}
              tone="accent"
            />
            <StatCard
              label="Embedding jobs"
              value={formatNumber(totals.embeddingRequests)}
              meta="Local embeddings · no provider cost"
            />
            <StatCard
              label="Unanswered questions"
              value={formatNumber(totals.unanswered)}
              meta="Recorded for follow-up and knowledge gaps"
              tone={totals.unanswered > 0 ? 'attention' : ''}
            />
            <StatCard
              label="Waiting for a human"
              value={formatNumber(totals.waiting_for_human)}
              meta={`${formatNumber(totals.active_conversations)} active conversations`}
              tone={totals.waiting_for_human > 0 ? 'attention' : ''}
            />
          </div>

          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Customer messages · last 14 days</h2>
                  <p>Volume of visitor messages per day.</p>
                </div>
              </div>

              {daily.length === 0 ? (
                <p className="small muted">No activity yet.</p>
              ) : (
                <div>
                  {daily.map((day) => (
                    <div className="bar-row" key={day.date}>
                      <span>{day.date.slice(5)}</span>
                      <div className="track" title={`${day.customer_messages} customer messages`}>
                        <div
                          className="fill"
                          style={{
                            width: `${Math.max(
                              2,
                              (Number(day.customer_messages) / maxMessages) * 100
                            )}%`,
                          }}
                        />
                      </div>
                      <span style={{ textAlign: 'right' }}>
                        {formatNumber(day.customer_messages)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Daily detail</h2>
                  <p>Messages and estimated spend by day.</p>
                </div>
              </div>

              <div className="table-wrap">
                <table className="table" style={{ minWidth: 420 }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="num">Customer</th>
                      <th className="num">AI</th>
                      <th className="num">Human</th>
                      <th className="num">Tokens</th>
                      <th className="num">Est. cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily
                      .slice()
                      .reverse()
                      .map((day) => (
                        <tr key={day.date}>
                          <td className="nowrap">{day.date}</td>
                          <td className="num">{formatNumber(day.customer_messages)}</td>
                          <td className="num">{formatNumber(day.ai_messages)}</td>
                          <td className="num">{formatNumber(day.human_messages)}</td>
                          <td className="num">{formatNumber(day.tokens)}</td>
                          <td className="num">{formatMoney(day.cost)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="section-title">
            <h2>Usage by model</h2>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Model</th>
                  <th className="num">AI requests</th>
                  <th className="num">Tokens</th>
                  <th className="num">Estimated cost</th>
                </tr>
              </thead>
              <tbody>
                {data.byModel.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="muted">
                      No AI usage recorded yet. Ask a question in the widget to generate usage.
                    </td>
                  </tr>
                ) : (
                  data.byModel.map((model) => (
                    <tr key={model.model}>
                      <td className="mono">{model.model}</td>
                      <td className="num">{formatNumber(model.requests)}</td>
                      <td className="num">{formatNumber(model.tokens)}</td>
                      <td className="num">{formatMoney(model.cost)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="banner-inline info" style={{ marginTop: 16 }}>
            <span aria-hidden="true">i</span>
            <div>
              <strong>Estimated, not billed.</strong> Cost uses the rates below and the token usage
              reported by your provider (or a character-based estimate when the provider omits it).
              Your provider invoice remains the source of truth.
              <div className="small" style={{ marginTop: 6 }}>
                Prompt ${data.rates.promptPer1M}/1M tokens · completion $
                {data.rates.completionPer1M}/1M tokens · embeddings $
                {data.rates.embeddingPer1M}/1M tokens · model{' '}
                <span className="mono">{data.rates.model}</span>
              </div>
            </div>
          </div>
        </>
      )}
    </BusinessShell>
  );
}
