'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  apiFetch,
  refreshSession,
  setAccessToken,
  setSessionListener,
} from '@/lib/api-client';
import type { AuthSessionResponse, RoleName, UserProfile } from '@/lib/types';

interface LoginInput {
  email: string;
  password: string;
}

interface RegisterInput {
  name: string;
  email: string;
  password: string;
  affiliation?: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  hasRole: (role: RoleName, venueId?: string) => boolean;
  login: (input: LoginInput) => Promise<UserProfile>;
  register: (input: RegisterInput) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setSessionListener((nextUser) => setUser(nextUser));
    let active = true;
    void refreshSession().then((session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setIsLoading(false);
    });
    return () => {
      active = false;
      setSessionListener(null);
    };
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<UserProfile> => {
    const data = await apiFetch<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
      skipAuthRetry: true,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (input: RegisterInput): Promise<UserProfile> => {
    const data = await apiFetch<AuthSessionResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
      skipAuthRetry: true,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        headers: { 'X-Requested-With': 'scholarhub' },
        skipAuthRetry: true,
      });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const me = await apiFetch<UserProfile>('/me');
      setUser(me);
      return me;
    } catch {
      return null;
    }
  }, []);

  const hasRole = useCallback(
    (role: RoleName, venueId?: string): boolean => {
      if (!user) return false;
      if (role === 'EDITOR' && venueId) {
        return user.roles.some((r) => r.role === 'EDITOR' && r.venueId === venueId);
      }
      return user.roles.some((r) => r.role === role);
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: Boolean(user),
      hasRole,
      login,
      register,
      logout,
      refreshProfile,
    }),
    [user, isLoading, hasRole, login, register, logout, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
