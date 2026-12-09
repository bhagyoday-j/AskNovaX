'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { apiRequest, auth, loginPath } from '@/lib/api';
import { LoadingScreen } from './Loading';

const SessionContext = createContext(null);

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession must be used inside AuthGuard');
  return session;
}

/**
 * Client-side session guard. The API validates the bearer token on every
 * request, so this only controls navigation — it is not the authorization
 * boundary.
 */
export default function AuthGuard({ scope = 'business', children }) {
  const [session, setSession] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stored = auth.get(scope);
    if (!stored?.token) {
      window.location.replace(loginPath(scope));
      return;
    }

    let cancelled = false;
    apiRequest(scope === 'platform' ? '/api/platform/me' : '/api/admin/me', { scope })
      .then((data) => {
        if (!cancelled) setSession({ ...stored, me: data });
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        auth.clear(scope);
        window.location.replace(loginPath(scope));
      });

    return () => {
      cancelled = true;
    };
  }, [scope]);

  if (!session) {
    return <LoadingScreen message={failed ? 'Redirecting to sign in…' : 'Loading your workspace…'} />;
  }

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}
