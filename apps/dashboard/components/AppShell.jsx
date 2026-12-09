'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { auth } from '@/lib/api';
import { useSession } from './AuthGuard';

export default function AppShell({
  scope = 'business',
  brandSub,
  nav,
  title,
  subtitle,
  actions,
  connected,
  footerLinks,
  children,
}) {
  const session = useSession();
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  const user = session.me?.user || session.user || {};
  const businessName = session.me?.business?.name || session.business?.name || brandSub;
  const subtitleText = businessName || brandSub;

  return (
    <div className={`shell ${navOpen ? 'nav-open' : ''}`}>
      <a className="skip" href="#main-content">
        Skip to content
      </a>

      <aside className="sidebar" aria-label="Main navigation">
        <div>
          <div className="brand">
            <span className="brand-mark">A</span>
            <div>
              <div className="brand-name" style={{ color: '#fff' }}>
                Ask<span>NovaX</span>
              </div>
              <span className="brand-sub">{subtitleText}</span>
            </div>
          </div>
        </div>

        <nav className="nav">
          {nav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link key={item.href} href={item.href} className={active ? 'active' : ''}>
                {item.label}
                {item.count ? <span className="count">{item.count}</span> : <span className="count" />}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="email">{user.email}</div>
          {footerLinks}
          <button type="button" onClick={() => auth.logout(scope)}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
            <button
              type="button"
              className="icon-btn menu-toggle"
              aria-label="Toggle navigation"
              aria-expanded={navOpen}
              onClick={() => setNavOpen((open) => !open)}
            >
              ☰
            </button>
            <div style={{ minWidth: 0 }}>
              <h1>{title}</h1>
              {subtitle ? <div className="sub">{subtitle}</div> : null}
            </div>
          </div>
          <div className="topbar-actions">
            {typeof connected === 'boolean' ? (
              <span className={`live-dot ${connected ? '' : 'offline'}`}>
                {connected ? 'Live' : 'Reconnecting'}
              </span>
            ) : null}
            {actions}
          </div>
        </header>

        <main className="content" id="main-content">
          {children}
        </main>
      </div>
    </div>
  );
}
