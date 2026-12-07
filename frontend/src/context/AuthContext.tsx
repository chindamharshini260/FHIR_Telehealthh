import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { apiFetch, parseJsonResponse, registerTokenGetter } from "../services/api";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  onboardingCompleted: boolean;
  authLoading: boolean;
  setSession: (user: AuthUser, token: string | null, onboardingCompleted: boolean) => void;
  setOnboardingCompleted: (completed: boolean) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  onboardingCompleted: true,
  authLoading: true,
  setSession: () => {},
  setOnboardingCompleted: () => {},
  refreshSession: async () => {},
  logout: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean>(true);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  useEffect(() => {
    registerTokenGetter(() => token);
  }, [token]);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiFetch("/api/auth/me");
      if (res.ok) {
        const data = await parseJsonResponse(res);
        setUser(data.user || null);
        setOnboardingCompleted(Boolean(data.onboardingCompleted));
      } else {
        setUser(null);
        setToken(null);
      }
    } catch {
      setUser(null);
      setToken(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    // Remove any legacy localStorage auth state from previous versions
    try {
      localStorage.removeItem("loggedInUser");
    } catch {
      // Ignore storage errors
    }
    refreshSession();
  }, [refreshSession]);

  const setSession = useCallback(
    (nextUser: AuthUser, nextToken: string | null, completed: boolean) => {
      registerTokenGetter(() => nextToken);
      setToken(nextToken);
      setUser(nextUser);
      setOnboardingCompleted(completed);
      setAuthLoading(false);
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors on sign out
    } finally {
      registerTokenGetter(() => null);
      setToken(null);
      setUser(null);
      setOnboardingCompleted(true);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        onboardingCompleted,
        authLoading,
        setSession,
        setOnboardingCompleted,
        refreshSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
