import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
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

const LEGACY_STORAGE_KEYS = [
  "loggedInUser",
  "token",
  "authToken",
  "sessionUser",
  "user",
  "role",
];

function clearLegacyAuthStorage() {
  for (const key of LEGACY_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}

function normalizeAuthUser(raw: AuthUser | null | undefined): AuthUser | null {
  if (!raw || !raw.id || !raw.role) return null;
  const role = String(raw.role).toLowerCase().trim();
  if (role !== "patient" && role !== "doctor" && role !== "admin") return null;
  return {
    id: String(raw.id),
    name: String(raw.name || ""),
    email: String(raw.email || ""),
    role,
  };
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
  const sessionVersionRef = useRef(0);

  useEffect(() => {
    registerTokenGetter(() => token);
  }, [token]);

  const refreshSession = useCallback(async () => {
    const versionAtStart = sessionVersionRef.current;
    try {
      const res = await apiFetch("/api/auth/me");
      if (versionAtStart !== sessionVersionRef.current) return;
      if (res.ok) {
        const data = await parseJsonResponse(res);
        const normalized = normalizeAuthUser(data.user);
        if (normalized) {
          setUser(normalized);
          setOnboardingCompleted(Boolean(data.onboardingCompleted));
        } else {
          registerTokenGetter(() => null);
          setUser(null);
          setToken(null);
          setOnboardingCompleted(true);
        }
      } else {
        registerTokenGetter(() => null);
        setUser(null);
        setToken(null);
        setOnboardingCompleted(true);
      }
    } catch {
      if (versionAtStart !== sessionVersionRef.current) return;
      registerTokenGetter(() => null);
      setUser(null);
      setToken(null);
      setOnboardingCompleted(true);
    } finally {
      if (versionAtStart === sessionVersionRef.current) {
        setAuthLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    clearLegacyAuthStorage();
    refreshSession();
  }, [refreshSession]);

  const setSession = useCallback(
    (nextUser: AuthUser, nextToken: string | null, completed: boolean) => {
      sessionVersionRef.current += 1;
      clearLegacyAuthStorage();
      const normalized = normalizeAuthUser(nextUser);
      if (!normalized) {
        registerTokenGetter(() => null);
        setToken(null);
        setUser(null);
        setOnboardingCompleted(true);
        setAuthLoading(false);
        return;
      }
      registerTokenGetter(() => nextToken);
      setToken(nextToken);
      setUser(normalized);
      setOnboardingCompleted(completed);
      setAuthLoading(false);
    },
    []
  );

  const logout = useCallback(async () => {
    sessionVersionRef.current += 1;
    clearLegacyAuthStorage();
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Ignore network errors on sign out
    } finally {
      registerTokenGetter(() => null);
      setToken(null);
      setUser(null);
      setOnboardingCompleted(true);
      setAuthLoading(false);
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
