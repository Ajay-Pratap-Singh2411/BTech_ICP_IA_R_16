import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from './api';
import { disconnectSocket } from '../realtime/socket';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (name: string, email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

export const DEV_BYPASS_AUTH = true; // TODO: set to false once backend auth is connected

const PREVIEW_USER: User = {
  _id: 'preview-user',
  name: 'Preview User',
  email: 'preview@local',
  role: 'ADMIN',
  isActive: true,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(DEV_BYPASS_AUTH ? PREVIEW_USER : null);
  const [loading, setLoading] = useState(!DEV_BYPASS_AUTH);

  const refreshMe = useCallback(async () => {
    if (DEV_BYPASS_AUTH) {
      setUser(PREVIEW_USER);
      setLoading(false);
      return;
    }
    try {
      const me = await api.get<User>('/auth/me');
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      disconnectSocket();
    });
    void refreshMe();
    return () => setUnauthorizedHandler(null);
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string): Promise<User> => {
    const loggedIn = await api.post<User>('/auth/login', { email, password });
    setUser(loggedIn);
    return loggedIn;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string): Promise<User> => {
    const created = await api.post<User>('/auth/register', { name, email, password });
    setUser(created);
    return created;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      disconnectSocket();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
