'use client';

import AuthGuard from '@/components/AuthGuard';
import LiveProvider from '@/components/LiveProvider';

export default function DashboardLayout({ children }) {
  return (
    <AuthGuard scope="business">
      <LiveProvider>{children}</LiveProvider>
    </AuthGuard>
  );
}
