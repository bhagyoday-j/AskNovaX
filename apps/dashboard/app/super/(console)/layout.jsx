'use client';

import AuthGuard from '@/components/AuthGuard';

export default function SuperConsoleLayout({ children }) {
  return <AuthGuard scope="platform">{children}</AuthGuard>;
}
