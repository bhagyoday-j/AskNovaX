'use client';

import Link from 'next/link';
import { useState } from 'react';
import { apiRequest, auth } from '@/lib/api';
import { demoUrl } from '@/lib/links';

export default function RegisterPage() {
  const [form, setForm] = useState({
    businessName: '',
    name: '',
    email: '',
    website: '',
    password: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  function update(field) {
    return (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  async function onSubmit(event) {
    event.preventDefault();
    setError('');

    if (form.businessName.trim().length < 2) {
      setError('Enter your business name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (
      form.password.length < 8 ||
      !/[a-zA-Z]/.test(form.password) ||
      !/[0-9]/.test(form.password)
    ) {
      setError('Password must be at least 8 characters and include a letter and a number.');
      return;
    }

    setBusy(true);
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          businessName: form.businessName.trim(),
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          website: form.website.trim(),
        },
      });
      auth.save('business', { token: data.token, user: data.user, business: data.business });
      setCreated(data);
    } catch (requestError) {
      setError(requestError.message || 'Could not create the workspace.');
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div>
          <Link className="brand" href="/login" style={{ textDecoration: 'none' }}>
            <span className="brand-mark">A</span>
            <span className="brand-name" style={{ color: '#fff' }}>
              Ask<span>NovaX</span>
            </span>
          </Link>
          <h1>
            Launch your <span className="chip">own</span> AI support desk in minutes.
          </h1>
          <p>
            Register your business, add FAQs or upload a PDF, then paste one script tag on your
            website. Every answer is grounded in the knowledge you control.
          </p>
          <ul className="hero-list">
            <li>Private workspace with tenant isolation</li>
            <li>Widget key and install snippet generated automatically</li>
            <li>Human handover and usage analytics included</li>
          </ul>
        </div>
        <div className="auth-foot">No credit card. Bring your own LLM provider key.</div>
      </section>

      <section className="auth-panel">
        <div className="auth-card wide">
          {created ? (
            <>
              <h2>Your workspace is ready</h2>
              <p className="lede">
                {created.business.name} is live. Keep the widget key safe — it identifies your
                workspace in the browser.
              </p>

              <div className="card" style={{ background: 'var(--canvas-soft)' }}>
                <div className="small muted" style={{ marginBottom: 6 }}>
                  Widget key
                </div>
                <div className="mono">{created.widget.widgetKey}</div>
                <div className="small muted" style={{ margin: '16px 0 6px' }}>
                  Install snippet
                </div>
                <div className="code-block">{created.widget.installSnippet}</div>
              </div>

              <ol className="small" style={{ color: 'var(--muted)', lineHeight: 1.8, paddingLeft: 18 }}>
                <li>Add at least one FAQ or upload a PDF so the assistant has knowledge.</li>
                <li>Allow your website domain in widget settings.</li>
                <li>
                  Paste the snippet before <span className="mono">&lt;/body&gt;</span> on your site.
                </li>
                <li>Ask a question in the widget — or open the demo site to test.</li>
              </ol>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
                <Link className="btn" href="/knowledge">
                  Add knowledge
                </Link>
                <Link className="btn btn-secondary" href="/settings">
                  Widget settings
                </Link>
                <a className="btn btn-ghost" href={demoUrl} target="_blank" rel="noopener noreferrer">
                  Open demo site ↗
                </a>
              </div>
            </>
          ) : (
            <>
              <h2>Create your workspace</h2>
              <p className="lede">You will be the first business admin for this workspace.</p>

              <div className="error-text" role="alert">
                {error}
              </div>

              <form onSubmit={onSubmit} noValidate>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="businessName">Business name</label>
                    <input
                      className="input"
                      id="businessName"
                      maxLength={80}
                      value={form.businessName}
                      onChange={update('businessName')}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="name">
                      Your name <span className="hint">(optional)</span>
                    </label>
                    <input className="input" id="name" maxLength={120} value={form.name} onChange={update('name')} />
                  </div>
                  <div className="field">
                    <label htmlFor="email">Work email</label>
                    <input
                      className="input"
                      id="email"
                      type="email"
                      autoComplete="email"
                      value={form.email}
                      onChange={update('email')}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="website">
                      Website <span className="hint">(optional)</span>
                    </label>
                    <input
                      className="input"
                      id="website"
                      placeholder="https://example.com"
                      value={form.website}
                      onChange={update('website')}
                    />
                  </div>
                  <div className="field span-2">
                    <label htmlFor="password">Password</label>
                    <input
                      className="input"
                      id="password"
                      type="password"
                      autoComplete="new-password"
                      value={form.password}
                      onChange={update('password')}
                      required
                    />
                    <span className="hint">At least 8 characters, with a letter and a number.</span>
                  </div>
                </div>
                <button className="btn" type="submit" style={{ width: '100%' }} disabled={busy}>
                  {busy ? 'Creating…' : 'Create workspace'}
                </button>
              </form>

              <div className="auth-alt">
                <span>
                  Already have an account? <Link href="/login">Sign in</Link>
                </span>
              </div>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
