import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getApiAccessToken, setApiAccessToken, setUnauthorizedHandler } from './api';
import { disconnectSocket } from '../realtime/socket';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  accessToken: string | null;
  loading: boolean;
  login: (email: string, password: string, role: User['role']) => Promise<User>;
  register: (name: string, email: string, password: string, role: User['role']) => Promise<RegistrationResponse>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

interface AuthResponse {
  user: User;
  accessToken: string;
}

type RegistrationResponse =
  | { user: User; accessToken: string; approvalRequired: false }
  | { user: User; approvalRequired: true };

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getApiAccessToken());
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const me = await api.get<User>('/auth/me');
      setUser(me);
    } catch {
      setApiAccessToken(null);
      setUser(null);
      setAccessToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setApiAccessToken(null);
      setUser(null);
      setAccessToken(null);
      disconnectSocket();
    });
    void refreshMe();
    return () => setUnauthorizedHandler(null);
  }, [refreshMe]);

  const login = useCallback(async (email: string, password: string, role: User['role']): Promise<User> => {
    const result = await api.post<AuthResponse>('/auth/login', { email, password, role });
    setApiAccessToken(result.accessToken);
    setAccessToken(result.accessToken);
    setUser(result.user);
    return result.user;
  }, []);

  const register = useCallback(async (
    name: string,
    email: string,
    password: string,
    role: User['role'],
  ): Promise<RegistrationResponse> => {
    const result = await api.post<RegistrationResponse>('/auth/register', { name, email, password, role });
    if (!result.approvalRequired) {
      setApiAccessToken(result.accessToken);
      setAccessToken(result.accessToken);
      setUser(result.user);
    }
    return result;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      disconnectSocket();
      setApiAccessToken(null);
      setUser(null);
      setAccessToken(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, accessToken, loading, login, register, logout, refreshMe }}>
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
