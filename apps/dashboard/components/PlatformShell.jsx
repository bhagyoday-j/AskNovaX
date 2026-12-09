'use client';

import AppShell from './AppShell';

const NAV = [
  { href: '/super/overview', label: 'Overview' },
  { href: '/super/businesses', label: 'Businesses' },
  { href: '/super/users', label: 'Users' },
  { href: '/super/activity', label: 'Activity log' },
  { href: '/super/health', label: 'System health' },
];

export default function PlatformShell({ title, subtitle, actions, children }) {
  return (
    <AppShell
      scope="platform"
      brandSub="Platform console"
      nav={NAV}
      title={title}
      subtitle={subtitle}
      actions={actions}
      footerLinks={
        <a href="/overview" target="_blank" rel="noopener noreferrer">
          Business dashboard ↗
        </a>
      }
    >
      {children}
    </AppShell>
  );
}
