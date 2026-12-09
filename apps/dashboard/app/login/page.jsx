'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiRequest, auth } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = auth.get('business');
    if (session?.token) router.replace('/overview');
  }, [router]);

  async function onSubmit(event) {
    event.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }

    setBusy(true);
    try {
      const data = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      auth.save('business', { token: data.token, user: data.user, business: data.business });
      router.replace('/overview');
    } catch (requestError) {
      setError(requestError.message || 'Sign in failed.');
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
            Support that answers <span className="chip">instantly</span>, hands over gracefully.
          </h1>
          <p>
            Your knowledge base powers every reply. When the AI cannot help, your team takes over
            in the same conversation — no refresh, no lost context.
          </p>
          <ul className="hero-list">
            <li>Grounded answers with source citations</li>
            <li>Live human handover inside the widget</li>
            <li>Conversation transcripts, analytics and usage costs</li>
          </ul>
        </div>
        <div className="auth-foot">Multi-tenant by design. Your data stays in your workspace.</div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <h2>Sign in to your workspace</h2>
          <p className="lede">Manage conversations, knowledge and your embedded widget.</p>

          <div className="error-text" role="alert">
            {error}
          </div>

          <form onSubmit={onSubmit} noValidate>
            <div className="field">
              <label htmlFor="email">Work email</label>
              <input
                className="input"
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                className="input"
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <button className="btn" type="submit" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="auth-alt">
            <span>
              New to AskNovaX? <Link href="/register">Create a workspace</Link>
            </span>
            <span>
              Platform team? <Link href="/super/login">Super admin</Link>
            </span>
          </div>
          <div className="auth-divider">Demo credentials</div>
          <p className="small muted">
            Seed data: <span className="mono">admin@demo.test</span> ·{' '}
            <span className="mono">demo1234</span> (from <span className="mono">SEED_ADMIN_PASSWORD</span>).
          </p>
        </div>
      </section>
    </main>
  );
}
