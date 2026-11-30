import type { User } from '@supabase/supabase-js';
import { useOutletContext } from 'react-router-dom';

export type AuthContext = {
  user: User | null;
  ready: boolean;
  configured: boolean;
  sessionError: string;
  onSignedIn: (user: User) => void;
  onPasswordSaved: () => void;
};

export function useAuth() {
  return useOutletContext<AuthContext>();
}
