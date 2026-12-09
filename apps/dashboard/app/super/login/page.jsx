'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiRequest, auth } from '@/lib/api';

export default function SuperLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = auth.get('platform');
    if (session?.token) router.replace('/super/overview');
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
      const data = await apiRequest('/api/platform/login', {
        method: 'POST',
        scope: 'platform',
        body: { email: email.trim(), password },
      });
      auth.save('platform', { token: data.token, user: data.user });
      router.replace('/super/overview');
    } catch (requestError) {
      setError(requestError.message || 'Sign in failed.');
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-hero">
        <div>
          <Link className="brand" href="/super/login" style={{ textDecoration: 'none' }}>
            <span className="brand-mark">A</span>
            <span className="brand-name" style={{ color: '#fff' }}>
              Ask<span>NovaX</span>
            </span>
          </Link>
          <h1>
            Platform control, <span className="chip">audited</span> by default.
          </h1>
          <p>
            Manage every business workspace, review AI usage and estimated spend, and keep the
            platform healthy — all from one console.
          </p>
          <ul className="hero-list">
            <li>Business lifecycle: activate, deactivate, suspend</li>
            <li>Platform users and super admin accounts</li>
            <li>System health, ingestion queue and audit trail</li>
          </ul>
        </div>
        <div className="auth-foot">Super admin credentials are never created through public sign-up.</div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <h2>Platform sign in</h2>
          <p className="lede">Restricted to super administrators.</p>

          <div className="error-text" role="alert">
            {error}
          </div>

          <form onSubmit={onSubmit} noValidate>
            <div className="field">
              <label htmlFor="email">Email</label>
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
              <Link href="/login">Business sign in</Link>
            </span>
          </div>
          <div className="auth-divider">Seeded account</div>
          <p className="small muted">
            <span className="mono">super@asknovax.test</span> — password from{' '}
            <span className="mono">SEED_SUPER_ADMIN_PASSWORD</span>.
          </p>
        </div>
      </section>
    </main>
  );
}
