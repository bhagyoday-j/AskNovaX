'use client';

import AppShell from './AppShell';
import { useLive } from './LiveProvider';
import { demoUrl } from '@/lib/links';

const NAV = [
  { href: '/overview', label: 'Overview' },
  { href: '/conversations', label: 'Conversations' },
  { href: '/knowledge', label: 'Knowledge base' },
  { href: '/analytics', label: 'Usage & analytics' },
  { href: '/settings', label: 'Widget settings' },
];

export default function BusinessShell({ title, subtitle, actions, children }) {
  const { connected, stats, refresh } = useLive();
  const waiting = stats?.stats?.waiting_for_human || 0;

  const nav = NAV.map((item) =>
    item.href === '/conversations' ? { ...item, count: waiting } : item
  );

  return (
    <AppShell
      scope="business"
      brandSub="Workspace"
      nav={nav}
      title={title}
      subtitle={subtitle}
      connected={connected}
      actions={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={refresh}>
            Refresh
          </button>
          {actions}
        </>
      }
      footerLinks={
        <a href={demoUrl} target="_blank" rel="noopener noreferrer">
          Open demo site ↗
        </a>
      }
    >
      {children}
    </AppShell>
  );
}
