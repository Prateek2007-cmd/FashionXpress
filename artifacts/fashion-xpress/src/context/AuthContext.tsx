import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiBaseUrl } from "@/lib/api-config";

export interface User {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  pincode?: string | null;
  address?: string | null;
  createdAt?: string;
}

interface AuthContextType {
  token: string | null;
  user: User | null;
  login: (token: string, user: User) => void;
  logout: () => void;
  isLoading: boolean;
  isAuthenticated: boolean;
  refreshUser: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const TOKEN_KEY = "token";
const USER_KEY = "tfx_user";

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode) — session still works in memory */
  }
}

function storageRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/** Restore the cached profile so role-based UI/guards render correctly on
 *  first paint instead of flashing logged-out / wrong-role while /auth/me
 *  is still in flight. Only trusted alongside a token. */
function readCachedUser(): User | null {
  if (!storageGet(TOKEN_KEY)) return null;
  try {
    const raw = storageGet(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.id === "number" &&
      typeof parsed.role === "string"
    ) {
      return parsed as User;
    }
  } catch {
    /* corrupt cache — ignore, /auth/me will repopulate it */
  }
  return null;
}

function persistUser(user: User | null) {
  if (user) storageSet(USER_KEY, JSON.stringify(user));
  else storageRemove(USER_KEY);
}

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [token, setToken] = useState<string | null>(() =>
    storageGet(TOKEN_KEY),
  );
  const [user, setUser] = useState<User | null>(() => readCachedUser());
  // Only block on loading when we have a token but no cached profile to
  // render from (e.g. sessions created before profile caching existed).
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !!storageGet(TOKEN_KEY) && !readCachedUser(),
  );
  const queryClient = useQueryClient();

  // Guards against a stale /auth/me response (started for an older token)
  // clearing or overwriting a newer login. Bumped on every login/logout
  // and cross-tab session change.
  const sessionGenRef = useRef(0);
  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  // Token whose profile login()/storage-sync already supplied, so the
  // token-change effect doesn't immediately re-fetch and flip loading on.
  const suppliedTokenRef = useRef<string | null>(null);

  const clearSession = useCallback(() => {
    sessionGenRef.current += 1;
    suppliedTokenRef.current = null;
    storageRemove(TOKEN_KEY);
    persistUser(null);
    setToken(null);
    setUser(null);
    setIsLoading(false);
  }, []);

  const fetchCurrentUser = useCallback(
    async (tok: string) => {
      const gen = sessionGenRef.current;
      const isStale = () =>
        gen !== sessionGenRef.current ||
        tokenRef.current !== tok ||
        storageGet(TOKEN_KEY) !== tok;

      // Only show a blocking loading state when there is no cached profile
      // to render from; a background refresh must not bounce the user.
      if (!readCachedUser()) setIsLoading(true);

      // One retry for transient failures (network, 5xx, 403, ...). Only a
      // definitive 401 clears the session — a cold-start 502, a dropped
      // connection, or a 403 must not log the user out.
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const res = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
              headers: { Authorization: `Bearer ${tok}` },
            });
            if (isStale()) return;

            if (res.status === 401) {
              clearSession();
              return;
            }
            if (!res.ok) {
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 800));
                if (isStale()) return;
                continue;
              }
              // Still failing after retry: keep token + cached profile.
              return;
            }
            const data = (await res.json()) as User;
            if (isStale()) return;
            setUser(data);
            persistUser(data);
            return;
          } catch {
            if (isStale()) return;
            if (attempt === 0) {
              await new Promise((r) => setTimeout(r, 800));
              if (isStale()) return;
              continue;
            }
            // Network error after retry — keep token + cached profile.
            return;
          }
        }
      } finally {
        if (!isStale()) setIsLoading(false);
      }
    },
    [clearSession],
  );

  // On mount or token change, validate/refresh the profile in background.
  useEffect(() => {
    if (!token) {
      setIsLoading(false);
      setUser(null);
      return;
    }
    if (suppliedTokenRef.current === token) {
      // login() just gave us this token + profile; nothing to fetch.
      setIsLoading(false);
      return;
    }
    fetchCurrentUser(token);
  }, [token, fetchCurrentUser]);

  // Sync login/logout across tabs. The storage event only fires in other
  // tabs, so this never loops back into the tab that made the change.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== TOKEN_KEY && e.key !== USER_KEY && e.key !== null) return;
      const newToken = storageGet(TOKEN_KEY);
      if (newToken === tokenRef.current) {
        // Profile-only update from another tab.
        if (newToken) {
          const cached = readCachedUser();
          if (cached) setUser(cached);
        }
        return;
      }
      sessionGenRef.current += 1;
      suppliedTokenRef.current = null;
      if (!newToken) {
        // Logged out in another tab.
        persistUser(null);
        setToken(null);
        setUser(null);
        setIsLoading(false);
        queryClient.clear();
      } else {
        // Logged in (or switched account) in another tab.
        const cached = readCachedUser();
        setToken(newToken);
        setUser(cached);
        setIsLoading(!cached);
        queryClient.invalidateQueries();
        // Token effect will validate via /auth/me in the background.
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  const login = (newToken: string, newUser: User) => {
    sessionGenRef.current += 1;
    suppliedTokenRef.current = newToken;
    storageSet(TOKEN_KEY, newToken);
    persistUser(newUser);
    setToken(newToken);
    setUser(newUser);
    setIsLoading(false);
    queryClient.invalidateQueries();
  };

  const logout = () => {
    storageRemove("guest_cart");
    storageRemove("guest_wishlist");
    try {
      sessionStorage.removeItem("checkout_draft");
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new Event("tfx-cart-updated"));
    clearSession();
    queryClient.clear();
    window.location.href = "/";
  };

  const refreshUser = () => {
    if (token) {
      suppliedTokenRef.current = null;
      fetchCurrentUser(token);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        login,
        logout,
        isLoading,
        isAuthenticated: !!token,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
