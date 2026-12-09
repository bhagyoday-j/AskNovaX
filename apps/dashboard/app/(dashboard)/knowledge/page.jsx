'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import BusinessShell from '@/components/BusinessShell';
import Modal from '@/components/Modal';
import { SkeletonRows } from '@/components/Loading';
import { useToast } from '@/components/ToastProvider';
import { apiRequest } from '@/lib/api';
import { DOC_STATUS_BADGE, formatDateTime, formatNumber } from '@/lib/format';

const TYPE_LABEL = { faq: 'FAQ', text: 'Text', pdf: 'PDF' };

export default function KnowledgePage() {
  const toast = useToast();
  const [documents, setDocuments] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('faq');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [faq, setFaq] = useState({ question: '', answer: '', title: '' });
  const [text, setText] = useState({ title: '', content: '' });
  const [pdf, setPdf] = useState({ title: '', file: null });
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const fileRef = useRef(null);

  const reload = useCallback(async () => {
    try {
      const data = await apiRequest('/api/admin/knowledge');
      setDocuments(data.documents);
      setError('');
    } catch (loadError) {
      setError(loadError.message || 'Could not load the knowledge base.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const processing = documents?.some((doc) => doc.status === 'pending' || doc.status === 'processing');

  useEffect(() => {
    if (!processing) return undefined;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [processing, reload]);

  async function submitFaq(event) {
    event.preventDefault();
    setFormError('');

    if (!faq.question.trim()) return setFormError('Question is required.');
    if (!faq.answer.trim()) return setFormError('Answer is required.');

    setSubmitting(true);
    try {
      await apiRequest('/api/admin/knowledge/faq', {
        method: 'POST',
        body: {
          question: faq.question.trim(),
          answer: faq.answer.trim(),
          title: faq.title.trim() || undefined,
        },
      });
      setFaq({ question: '', answer: '', title: '' });
      toast('FAQ added — indexing has started.', 'info');
      await reload();
    } catch (requestError) {
      setFormError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitText(event) {
    event.preventDefault();
    setFormError('');

    if (!text.title.trim()) return setFormError('Title is required.');
    if (text.content.trim().length < 20) {
      return setFormError('Content must be at least 20 characters.');
    }

    setSubmitting(true);
    try {
      await apiRequest('/api/admin/knowledge/text', {
        method: 'POST',
        body: { title: text.title.trim(), content: text.content },
      });
      setText({ title: '', content: '' });
      toast('Text document added — indexing has started.', 'info');
      await reload();
    } catch (requestError) {
      setFormError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitPdf(event) {
    event.preventDefault();
    setFormError('');

    if (!pdf.file) return setFormError('Choose a PDF file to upload.');
    if (pdf.file.type && pdf.file.type !== 'application/pdf') {
      return setFormError('Only PDF files are supported.');
    }

    const formData = new FormData();
    formData.append('file', pdf.file);
    if (pdf.title.trim()) formData.append('title', pdf.title.trim());

    setSubmitting(true);
    try {
      await apiRequest('/api/admin/knowledge/pdf', { method: 'POST', formData });
      setPdf({ title: '', file: null });
      if (fileRef.current) fileRef.current.value = '';
      toast('PDF uploaded and extracted — indexing has started.', 'info');
      await reload();
    } catch (requestError) {
      setFormError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function reindex(document) {
    try {
      await apiRequest(`/api/admin/knowledge/${document.id}/reindex`, { method: 'POST' });
      toast('Document queued for reindexing.', 'info');
      await reload();
    } catch (requestError) {
      toast(requestError.message, 'error');
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    try {
      await apiRequest(`/api/admin/knowledge/${pendingDelete.id}`, { method: 'DELETE' });
      toast('Document deleted.', 'info');
      setPendingDelete(null);
      await reload();
    } catch (requestError) {
      toast(requestError.message, 'error');
    }
  }

  async function openDetail(document) {
    setDetail({ loading: true, document });
    setDetailLoading(true);
    try {
      const data = await apiRequest(`/api/admin/knowledge/${document.id}`);
      setDetail({ document: data.document });
    } catch (requestError) {
      toast(requestError.message, 'error');
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <BusinessShell
      title="Knowledge base"
      subtitle="FAQs, pasted text and PDFs power every grounded answer."
    >
      {error ? <div className="error-text">{error}</div> : null}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Add knowledge</h2>
              <p>New documents are chunked and embedded in the background.</p>
            </div>
          </div>

          <div className="tabs" role="tablist" aria-label="Knowledge type">
            {[
              ['faq', 'FAQ'],
              ['text', 'Pasted text'],
              ['pdf', 'PDF'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                className={tab === value ? 'active' : ''}
                onClick={() => {
                  setTab(value);
                  setFormError('');
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="error-text">{formError}</div>

          {tab === 'faq' ? (
            <form onSubmit={submitFaq}>
              <div className="field">
                <label htmlFor="faq-question">Question</label>
                <input
                  className="input"
                  id="faq-question"
                  maxLength={500}
                  value={faq.question}
                  onChange={(event) => setFaq({ ...faq, question: event.target.value })}
                  placeholder="What is your return policy?"
                />
              </div>
              <div className="field">
                <label htmlFor="faq-answer">Answer</label>
                <textarea
                  className="textarea"
                  id="faq-answer"
                  maxLength={5000}
                  value={faq.answer}
                  onChange={(event) => setFaq({ ...faq, answer: event.target.value })}
                  placeholder="Returns are accepted within 30 days of delivery…"
                />
              </div>
              <div className="field">
                <label htmlFor="faq-title">
                  Title <span className="hint">(optional, defaults to the question)</span>
                </label>
                <input
                  className="input"
                  id="faq-title"
                  maxLength={200}
                  value={faq.title}
                  onChange={(event) => setFaq({ ...faq, title: event.target.value })}
                />
              </div>
              <button className="btn" type="submit" disabled={submitting}>
                {submitting ? 'Adding…' : 'Add FAQ'}
              </button>
            </form>
          ) : null}

          {tab === 'text' ? (
            <form onSubmit={submitText}>
              <div className="field">
                <label htmlFor="text-title">Title</label>
                <input
                  className="input"
                  id="text-title"
                  maxLength={200}
                  value={text.title}
                  onChange={(event) => setText({ ...text, title: event.target.value })}
                  placeholder="Shipping and delivery"
                />
              </div>
              <div className="field">
                <label htmlFor="text-content">Content</label>
                <textarea
                  className="textarea"
                  id="text-content"
                  style={{ minHeight: 190 }}
                  value={text.content}
                  onChange={(event) => setText({ ...text, content: event.target.value })}
                  placeholder="Paste policies, product notes or internal documentation…"
                />
                <span className="hint">{text.content.length} characters · minimum 20</span>
              </div>
              <button className="btn" type="submit" disabled={submitting}>
                {submitting ? 'Adding…' : 'Add text'}
              </button>
            </form>
          ) : null}

          {tab === 'pdf' ? (
            <form onSubmit={submitPdf}>
              <div className="field">
                <label htmlFor="pdf-file">PDF file</label>
                <input
                  className="input"
                  id="pdf-file"
                  type="file"
                  accept="application/pdf,.pdf"
                  ref={fileRef}
                  onChange={(event) => setPdf({ ...pdf, file: event.target.files?.[0] || null })}
                />
                <span className="hint">
                  Text-based PDFs only (scanned images cannot be extracted). Upload limit is set by
                  UPLOAD_MAX_BYTES.
                </span>
              </div>
              <div className="field">
                <label htmlFor="pdf-title">
                  Title <span className="hint">(optional)</span>
                </label>
                <input
                  className="input"
                  id="pdf-title"
                  maxLength={200}
                  value={pdf.title}
                  onChange={(event) => setPdf({ ...pdf, title: event.target.value })}
                />
              </div>
              <button className="btn" type="submit" disabled={submitting}>
                {submitting ? 'Uploading…' : 'Upload PDF'}
              </button>
            </form>
          ) : null}
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h2>How ingestion works</h2>
              <p>Everything below is handled by the existing Day 2 pipeline.</p>
            </div>
          </div>
          <ol className="small muted" style={{ lineHeight: 1.8, paddingLeft: 18, margin: 0 }}>
            <li>The document is stored with its extracted text and queued.</li>
            <li>The worker splits it into overlapping chunks and embeds them locally.</li>
            <li>Status moves from pending → processing → ready (or failed with an error).</li>
            <li>Only ready chunks are retrieved, scoped to your business with a similarity threshold.</li>
          </ol>
          <div className="divider" />
          <div className="row-between">
            <div>
              <div className="small muted">Documents</div>
              <div style={{ fontSize: 22, fontWeight: 600 }}>
                {formatNumber(documents?.length || 0)}
              </div>
            </div>
            <div>
              <div className="small muted">Ready chunks</div>
              <div style={{ fontSize: 22, fontWeight: 600 }}>
                {formatNumber(
                  (documents || [])
                    .filter((doc) => doc.status === 'ready')
                    .reduce((total, doc) => total + Number(doc.chunk_count || 0), 0)
                )}
              </div>
            </div>
            <div>
              <div className="small muted">Processing</div>
              <div style={{ fontSize: 22, fontWeight: 600 }}>
                {formatNumber(
                  (documents || []).filter(
                    (doc) => doc.status === 'pending' || doc.status === 'processing'
                  ).length
                )}
              </div>
            </div>
          </div>
          {processing ? (
            <div className="banner-inline info" style={{ marginTop: 16 }}>
              <span className="spinner small" aria-hidden="true" />
              <span>Indexing in progress — this list refreshes automatically.</span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="section-title">
        <h2>Documents</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={reload}>
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="card">
          <SkeletonRows rows={5} />
        </div>
      ) : documents?.length === 0 ? (
        <div className="card">
          <div className="empty">
            <strong>No knowledge yet</strong>
            <p className="small">Add a FAQ, paste text or upload a PDF to get started.</p>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Status</th>
                <th className="num">Chunks</th>
                <th>Added</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {documents.map((document) => (
                <tr key={document.id}>
                  <td>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: 0, textAlign: 'left', fontWeight: 600 }}
                      onClick={() => openDetail(document)}
                    >
                      {document.title}
                    </button>
                    {document.error || document.job_error ? (
                      <div className="small" style={{ color: 'var(--danger)', marginTop: 4 }}>
                        {document.error || document.job_error}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <span className="badge badge-plain">{TYPE_LABEL[document.type] || document.type}</span>
                  </td>
                  <td>
                    <span className={`badge ${DOC_STATUS_BADGE[document.status] || ''}`}>
                      {document.status}
                    </span>
                  </td>
                  <td className="num">{formatNumber(document.chunk_count)}</td>
                  <td className="small muted nowrap">{formatDateTime(document.created_at)}</td>
                  <td>
                    <div className="actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openDetail(document)}
                      >
                        View
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => reindex(document)}
                      >
                        Reindex
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setPendingDelete(document)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(detail)}
        wide
        title={detail?.document?.title || 'Document'}
        subtitle={
          detail?.document
            ? `${TYPE_LABEL[detail.document.type] || detail.document.type} · ${detail.document.status} · ${formatNumber(
                detail.document.chunk_count || detail.document.chunks?.length || 0
              )} chunks`
            : ''
        }
        onClose={() => setDetail(null)}
        actions={[{ label: 'Close', onClick: () => setDetail(null) }]}
      >
        {detailLoading ? (
          <SkeletonRows rows={4} />
        ) : detail?.document ? (
          <>
            {detail.document.error ? (
              <div className="error-text">{detail.document.error}</div>
            ) : null}
            <div className="small muted" style={{ marginBottom: 8 }}>
              Preview (first 5,000 characters)
            </div>
            <pre
              className="code-block"
              style={{ maxHeight: 320, overflow: 'auto', whiteSpace: 'pre-wrap' }}
            >
              {detail.document.content_preview || 'No extracted text available.'}
            </pre>
            {detail.document.chunks?.length ? (
              <>
                <div className="small muted" style={{ margin: '16px 0 8px' }}>
                  Chunks
                </div>
                <div className="stack">
                  {detail.document.chunks.slice(0, 5).map((chunk) => (
                    <div key={chunk.id} className="card card-tight" style={{ background: '#fbfbfd' }}>
                      <div className="small">{chunk.content.slice(0, 280)}…</div>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(pendingDelete)}
        title="Delete this document?"
        onClose={() => setPendingDelete(null)}
        actions={[
          { label: 'Cancel', onClick: () => setPendingDelete(null) },
          { label: 'Delete', variant: 'btn-danger', onClick: confirmDelete },
        ]}
      >
        <p style={{ margin: 0 }}>
          <strong>{pendingDelete?.title}</strong> and all of its chunks will be removed from the
          knowledge base. Answers that cited this document will stop being available.
        </p>
      </Modal>
    </BusinessShell>
  );
}
