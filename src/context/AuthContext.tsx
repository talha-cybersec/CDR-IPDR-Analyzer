import React, { createContext, useContext, useState } from 'react';

interface AuthContextValue {
  isAuthenticated: boolean;
  username: string;
  login: (username: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const AUTH_KEY = 'cdr_analyzer_auth_user';

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [username, setUsername] = useState<string>(() => {
    return sessionStorage.getItem(AUTH_KEY) || '';
  });

  const isAuthenticated = Boolean(username);

  const login = (user: string) => {
    const trimmed = user.trim() || 'Analyst';
    sessionStorage.setItem(AUTH_KEY, trimmed);
    setUsername(trimmed);
  };

  const logout = () => {
    sessionStorage.removeItem(AUTH_KEY);
    setUsername('');
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, username, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
