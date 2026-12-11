import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createApiClient, type ApiClient } from "@/api/client";
import type { WorkerSummary } from "@/api/types";
import { clearSession, loadSession, saveSession } from "./storage";

interface AuthState {
  ready: boolean;
  token: string | null;
  worker: WorkerSummary | null;
  api: ApiClient;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [worker, setWorker] = useState<WorkerSummary | null>(null);

  const api = useMemo(
    () =>
      createApiClient({
        getToken: () => token,
      }),
    [token],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const session = await loadSession();
      if (!cancelled && session) {
        setToken(session.token);
        setWorker(session.worker);
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const client = createApiClient();
    const res = await client.loginWorker(email.trim(), password);
    await saveSession(res.token, res.worker);
    setToken(res.token);
    setWorker(res.worker);
  }, []);

  const logout = useCallback(async () => {
    await clearSession();
    setToken(null);
    setWorker(null);
  }, []);

  const value = useMemo(
    () => ({ ready, token, worker, api, login, logout }),
    [ready, token, worker, api, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
