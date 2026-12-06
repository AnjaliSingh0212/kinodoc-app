import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  apiRequest,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredToken,
} from '../api/client';
import type { TokenResponse, UserSummary } from '../types/api';
import { AuthContext, type RegisterInput } from './authState';

async function fetchActiveUser(): Promise<UserSummary | null> {
  const token = getStoredToken();
  if (!token) return null;
  try {
    return await apiRequest<UserSummary>('/auth/me');
  } catch {
    setStoredToken(null);
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const clearSession = useCallback(() => {
    setStoredToken(null);
    setUser(null);
  }, []);

  const refreshMe = useCallback(async () => {
    const me = await fetchActiveUser();
    setUser(me);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(clearSession);
    let active = true;
    void fetchActiveUser()
      .then((me) => {
        if (active) setUser(me);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [clearSession]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<TokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (payload: RegisterInput) => {
    const res = await apiRequest<TokenResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setStoredToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await apiRequest('/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore network error on logout
    } finally {
      clearSession();
    }
  }, [clearSession]);

  return (
    <AuthContext.Provider value={{ user, isLoading, login, register, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}
