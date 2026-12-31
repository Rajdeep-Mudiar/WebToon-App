import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

import { api, initApiClient, setStoredToken, getStoredToken } from '../api/client';
import type { User } from '../api/types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (payload: {
    email: string;
    username: string;
    display_name: string;
    password: string;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateLocalUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const bootstrap = useCallback(async () => {
    try {
      await initApiClient();
      if (getStoredToken()) {
        const res = await api.me();
        setUser(res.user);
      }
    } catch {
      await setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const signIn = async (email: string, password: string) => {
    const res = await api.login(email, password);
    await setStoredToken(res.access_token);
    setUser(res.user);
  };

  const signUp = async (payload: {
    email: string;
    username: string;
    display_name: string;
    password: string;
  }) => {
    const res = await api.register(payload);
    await setStoredToken(res.access_token);
    setUser(res.user);
  };

  const signOut = async () => {
    await setStoredToken(null);
    setUser(null);
  };

  const refreshUser = async () => {
    try {
      const res = await api.me();
      setUser(res.user);
    } catch {
      // ignore
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signIn,
        signUp,
        signOut,
        refreshUser,
        updateLocalUser: setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
