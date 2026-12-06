import { createContext, useContext } from 'react';
import type { UserSummary } from '../types/api';

export interface RegisterInput {
  email: string;
  password: string;
  phone?: string;
  full_name?: string;
  preferred_language?: 'en' | 'hi' | 'mr';
  accepted_terms: boolean;
}

export interface AuthContextValue {
  user: UserSummary | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<UserSummary>;
  register: (payload: RegisterInput) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
