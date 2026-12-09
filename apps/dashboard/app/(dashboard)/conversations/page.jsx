'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import BusinessShell from '@/components/BusinessShell';
import { SkeletonRows } from '@/components/Loading';
import { useLive } from '@/components/LiveProvider';
import { useToast } from '@/components/ToastProvider';
import { apiRequest } from '@/lib/api';
import {
  displayStatus,
  formatDateTime,
  formatTime,
  relativeTime,
  STATUS_BADGE,
  visitorName,
} from '@/lib/format';

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ai_active', label: 'AI active' },
  { value: 'waiting_for_human', label: 'Human requested' },
  { value: 'human_active', label: 'Human active' },
  { value: 'closed', label: 'Resolved' },
];

const MODE_OPTIONS = [
  { value: '', label: 'AI + human' },
  { value: 'ai', label: 'AI-handled only' },
  { value: 'human', label: 'Human-handled only' },
];

function roleLabel(role) {
  if (role === 'visitor') return 'Customer';
  if (role === 'human') return 'Human agent';
  return 'AI assistant';
}

function randomId() {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `m_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function ConversationsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlId = searchParams.get('id') || '';
  const { refreshKey, reloadStats } = useLive();
  const toast = useToast();

  const [selected, setSelected] = useState(urlId);
  const [filters, setFilters] = useState({ q: '', status: '', mode: '', page: 1 });
  const [searchInput, setSearchInput] = useState('');
  const [list, setList] = useState(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const transcriptRef = useRef(null);

  useEffect(() => {
    setSelected(urlId);
  }, [urlId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) =>
        current.q === searchInput ? current : { ...current, q: searchInput, page: 1 }
      );
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const reloadList = useCallback(async () => {
    const params = new URLSearchParams({ page: String(filters.page), pageSize: '20' });
    if (filters.q) params.set('q', filters.q);
    if (filters.status) params.set('status', filters.status);
    if (filters.mode) params.set('mode', filters.mode);

    setListLoading(true);
    try {
      const data = await apiRequest(`/api/admin/conversations?${params.toString()}`);
      setList(data);
      setListError('');
    } catch (error) {
      setListError(error.message || 'Could not load conversations.');
    } finally {
      setListLoading(false);
    }
  }, [filters]);

  const reloadTranscript = useCallback(async (id) => {
    if (!id) return;
    setDetailLoading(true);
    try {
      const data = await apiRequest(`/api/admin/conversations/${id}`);
      setTranscript(data);
      setDetailError('');
    } catch (error) {
      setTranscript(null);
      setDetailError(error.message || 'Could not load this conversation.');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadList();
  }, [reloadList, refreshKey]);

  useEffect(() => {
    if (!selected) {
      setTranscript(null);
      return;
    }
    reloadTranscript(selected);
    apiRequest(`/api/admin/conversations/${selected}/read`, { method: 'POST' }).catch(() => {});
  }, [selected, refreshKey, reloadTranscript]);

  useEffect(() => {
    const element = transcriptRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [transcript]);

  function selectConversation(id) {
    setSelected(id);
    router.replace(`/conversations?id=${id}`, { scroll: false });
  }

  async function runAction(action, message) {
    setActionBusy(action);
    try {
      await apiRequest(`/api/admin/conversations/${selected}/${action}`, { method: 'POST' });
      toast(message, 'info');
      await reloadTranscript(selected);
      await reloadList();
      reloadStats();
      setSendError('');
    } catch (error) {
      toast(error.message || 'The action could not be completed.', 'error');
    } finally {
      setActionBusy('');
    }
  }

  async function sendMessage(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;

    setSending(true);
    setSendError('');
    try {
      await apiRequest(`/api/admin/conversations/${selected}/messages`, {
        method: 'POST',
        body: { content, clientMessageId: randomId() },
      });
      setDraft('');
      await reloadTranscript(selected);
      await reloadList();
    } catch (error) {
      setSendError(error.message || 'The message could not be sent.');
    } finally {
      setSending(false);
    }
  }

  const conversation = transcript?.conversation;
  const status = conversation?.status;
  const isHuman = status === 'human_active';
  const isClosed = status === 'closed';
  const pagination = list?.pagination;

  return (
    <BusinessShell title="Conversations" subtitle="Every AI and human conversation with live updates.">
      <div className="toolbar">
        <div className="search">
          <input
            className="input"
            type="search"
            placeholder="Search visitor or message text…"
            value={searchInput}
            aria-label="Search conversations"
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
        <select
          className="select"
          aria-label="Filter by handling mode"
          value={filters.mode}
          onChange={(event) =>
            setFilters((current) => ({ ...current, mode: event.target.value, page: 1 }))
          }
        >
          {MODE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {listError ? <div className="error-text">{listError}</div> : null}

      <div className="split">
        <div className="list-card">
          <div className="list-head">
            <h2>Inbox</h2>
            <span className="small muted">
              {pagination ? `${pagination.total} total` : '—'}
            </span>
          </div>

          <div className="conv-list">
            {listLoading && !list ? (
              <div style={{ padding: 16 }}>
                <SkeletonRows rows={5} />
              </div>
            ) : list?.conversations.length === 0 ? (
              <div className="empty">
                <strong>No conversations match</strong>
                <p className="small">
                  Try a different search or filter. New visitor messages appear here in real time.
                </p>
              </div>
            ) : (
              list?.conversations.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`conv-item ${selected === item.id ? 'active' : ''}`}
                  onClick={() => selectConversation(item.id)}
                  aria-pressed={selected === item.id}
                >
                  <div className="row">
                    <span className="who">{visitorName(item.visitorId)}</span>
                    <span className="time">{relativeTime(item.lastMessageAt)}</span>
                  </div>
                  <div className="preview">
                    {item.lastMessage
                      ? `${roleLabel(item.lastMessage.role)}: ${item.lastMessage.content}`
                      : 'No messages yet'}
                  </div>
                  <div className="tags">
                    <span className={`badge ${STATUS_BADGE[item.displayStatus] || ''}`}>
                      {displayStatus(item.displayStatus)}
                    </span>
                    <span
                      className={`badge badge-plain ${
                        item.mode === 'human' ? 'badge-human' : 'badge-ai'
                      }`}
                    >
                      {item.mode === 'human' ? 'Human' : 'AI'}
                    </span>
                    {item.unreadCount > 0 ? (
                      <span className="unread" aria-label={`${item.unreadCount} unread`}>
                        {item.unreadCount}
                      </span>
                    ) : null}
                  </div>
                </button>
              ))
            )}
          </div>

          {pagination ? (
            <div className="pager">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={pagination.page <= 1}
                onClick={() => setFilters((current) => ({ ...current, page: current.page - 1 }))}
              >
                Previous
              </button>
              <span>
                Page {pagination.page} of {pagination.totalPages}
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
        </div>

        <div className="detail-card">
          {!selected ? (
            <div className="center-empty">
              <div className="glyph" aria-hidden="true">
                ✳
              </div>
              <strong>Select a conversation</strong>
              <p className="small">
                Open a transcript to review AI answers, take over from the assistant and reply to
                the customer.
              </p>
            </div>
          ) : detailError ? (
            <div className="center-empty">
              <strong>Conversation unavailable</strong>
              <p className="small">{detailError}</p>
            </div>
          ) : detailLoading && !transcript ? (
            <div className="center-empty">
              <span className="spinner" aria-hidden="true" />
              <p className="small" style={{ marginTop: 12 }}>
                Loading transcript…
              </p>
            </div>
          ) : conversation ? (
            <>
              <div className="detail-head">
                <div>
                  <h2>
                    {visitorName(conversation.visitorId)}
                    <span className={`badge ${STATUS_BADGE[conversation.displayStatus] || ''}`}>
                      {displayStatus(conversation.displayStatus)}
                    </span>
                    <span
                      className={`badge badge-plain ${
                        conversation.mode === 'human' ? 'badge-human' : 'badge-ai'
                      }`}
                    >
                      {conversation.mode === 'human' ? 'Human-handled' : 'AI-handled'}
                    </span>
                  </h2>
                  <div className="meta">
                    Started {formatDateTime(conversation.createdAt)} · {conversation.messageCount}{' '}
                    messages
                    {conversation.assignedEmail ? ` · Assigned to ${conversation.assignedEmail}` : ''}
                  </div>
                </div>

                <div className="detail-actions">
                  {!isHuman && !isClosed ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={actionBusy === 'takeover'}
                      onClick={() =>
                        runAction(
                          'takeover',
                          status === 'waiting_for_human'
                            ? 'You accepted the handover request.'
                            : 'You took over this conversation.'
                        )
                      }
                    >
                      {actionBusy === 'takeover'
                        ? 'Taking over…'
                        : status === 'waiting_for_human'
                          ? 'Accept handover'
                          : 'Take over'}
                    </button>
                  ) : null}

                  {isHuman ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={actionBusy === 'release'}
                      onClick={() => runAction('release', 'Control returned to the AI assistant.')}
                    >
                      {actionBusy === 'release' ? 'Returning…' : 'Return to AI'}
                    </button>
                  ) : null}

                  {isClosed ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={actionBusy === 'reopen'}
                      onClick={() => runAction('reopen', 'Conversation reopened.')}
                    >
                      {actionBusy === 'reopen' ? 'Reopening…' : 'Reopen'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={actionBusy === 'resolve'}
                      onClick={() => runAction('resolve', 'Conversation resolved.')}
                    >
                      {actionBusy === 'resolve' ? 'Resolving…' : 'Resolve'}
                    </button>
                  )}
                </div>
              </div>

              {transcript.unanswered.length > 0 ? (
                <div className="banner-inline" style={{ margin: '12px 18px 0' }}>
                  <span aria-hidden="true">?</span>
                  <div>
                    <strong>
                      {transcript.unanswered.length} unanswered question
                      {transcript.unanswered.length === 1 ? '' : 's'} recorded
                    </strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {transcript.unanswered.map((item) => (
                        <li key={item.id}>
                          {item.question} <span className="muted">({relativeTime(item.created_at)})</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}

              <div className="transcript" ref={transcriptRef}>
                {transcript.messages.length === 0 ? (
                  <div className="system-note">No messages in this conversation yet.</div>
                ) : (
                  transcript.messages.map((message) => (
                    <div key={message.id} className={`msg-row ${message.role}`}>
                      <div className="msg-label">
                        <span>{roleLabel(message.role)}</span>
                        {message.senderEmail ? <span>· {message.senderEmail}</span> : null}
                        <span>· {formatTime(message.createdAt)}</span>
                      </div>
                      <div className="msg-bubble">{message.content}</div>
                      {message.citations?.length ? (
                        <details className="msg-citations">
                          <summary>Sources ({message.citations.length})</summary>
                          <ol>
                            {message.citations.map((citation) => (
                              <li key={`${message.id}-${citation.index}`}>
                                <div className="source-title">
                                  [{citation.index}] {citation.title}
                                </div>
                                {citation.snippet ? (
                                  <div className="snippet">{citation.snippet}</div>
                                ) : null}
                              </li>
                            ))}
                          </ol>
                        </details>
                      ) : null}
                    </div>
                  ))
                )}
              </div>

              <form className="composer" onSubmit={sendMessage}>
                {sendError ? <div className="error-text">{sendError}</div> : null}
                <div className="hint">
                  {isClosed ? (
                    <span>This conversation is resolved. Reopen it to reply.</span>
                  ) : isHuman ? (
                    <span>
                      Replying as <strong>human agent</strong>. The AI stays paused until you return
                      control.
                    </span>
                  ) : (
                    <span>
                      Sending a reply will <strong>take over</strong> this conversation from the AI.
                    </span>
                  )}
                  <span className="muted">Enter to send · Shift+Enter for a new line</span>
                </div>
                <div className="row">
                  <textarea
                    aria-label="Message to the customer"
                    placeholder={isClosed ? 'Conversation resolved' : 'Type your reply…'}
                    value={draft}
                    disabled={isClosed || sending}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        sendMessage(event);
                      }
                    }}
                  />
                  <button
                    className="btn"
                    type="submit"
                    disabled={isClosed || sending || !draft.trim()}
                  >
                    {sending ? 'Sending…' : 'Send reply'}
                  </button>
                </div>
              </form>
            </>
          ) : null}
        </div>
      </div>
    </BusinessShell>
  );
}

export default function ConversationsPage() {
  return (
    <Suspense fallback={<div className="loading-screen">Loading conversations…</div>}>
      <ConversationsView />
    </Suspense>
  );
}
