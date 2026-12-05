"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { components } from "@/api/schema";
import { api } from "@/lib/api";

type User = components["schemas"]["User"];

const PUBLIC_PATHS = ["/login"];

interface CurrentUserContextValue {
  user: User | undefined;
  error: unknown;
  reload: () => void;
  setUser: (user: User) => void;
}

const CurrentUserContext = createContext<CurrentUserContextValue>({
  user: undefined,
  error: undefined,
  reload: () => {},
  setUser: () => {},
});

/**
 * Asks the server once "who am I" (the session cookie is httpOnly, so the page cannot read it) and shares the answer
 * with every component. A visitor without a session gets a 401, and `api()` sends them to sign in.
 */
export function CurrentUserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User>();
  const [error, setError] = useState<unknown>();
  const [epoch, setEpoch] = useState(0);
  const routePathname = usePathname();
  const windowPathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const onPublicPage =
    PUBLIC_PATHS.includes(windowPathname) || (routePathname !== null && PUBLIC_PATHS.includes(routePathname));

  const reload = useCallback(() => {
    setError(undefined);
    setEpoch((n) => n + 1);
  }, []);

  useEffect(() => {
    if (onPublicPage) return;
    let cancelled = false;
    // A 401 has already sent the visitor to sign in (in api()); after any other failure keep `error` so consumers can offer retry.
    api<User>("/me")
      .then((loaded) => {
        if (!cancelled) {
          setUser(loaded);
          setError(undefined);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [onPublicPage, routePathname, epoch]);

  return <CurrentUserContext value={{ user, error, reload, setUser }}>{children}</CurrentUserContext>;
}

/** The signed-in user, or undefined while the answer is on its way (or on the sign-in pages). */
export function useCurrentUser(): User | undefined {
  return useContext(CurrentUserContext).user;
}

/** The full current-user state including load error and retry trigger so forms do not spin forever on backend failure. */
export function useCurrentUserState(): { user: User | undefined; error: unknown; reload: () => void } {
  const { user, error, reload } = useContext(CurrentUserContext);
  return { user, error, reload };
}

/** Updates the cached current user after a profile change (e.g. PATCH /me). */
export function useUpdateCurrentUser(): (user: User) => void {
  return useContext(CurrentUserContext).setUser;
}
