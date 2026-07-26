import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { tryRefresh } from '../../lib/api-client.js';
import { authStore } from './auth-store.js';
import { me, type PublicUser } from './api.js';

/** Subscribe to the in-memory access token. */
export function useAccessToken(): string | null {
  const [token, setToken] = useState(authStore.get());
  useEffect(() => authStore.subscribe(() => setToken(authStore.get())), []);
  return token;
}

/**
 * On mount, attempt a silent refresh (httpOnly cookie) then load the current user.
 * Returns { user, isLoading } — the app shows the auth screen when user is null.
 */
export function useCurrentUser() {
  const token = useAccessToken();
  const [bootstrapped, setBootstrapped] = useState(false);

  useEffect(() => {
    let active = true;
    if (authStore.get()) {
      setBootstrapped(true);
      return;
    }
    tryRefresh().finally(() => {
      if (active) setBootstrapped(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const query = useQuery<PublicUser | null>({
    queryKey: ['me', token],
    queryFn: () => (authStore.get() ? me() : Promise.resolve(null)),
    enabled: bootstrapped,
  });

  return { user: query.data ?? null, isLoading: !bootstrapped || query.isLoading };
}
