"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { components } from "@/api/schema";
import { api } from "@/lib/api";
import { INBOX_POLL_MS } from "@/lib/useInbox";

type UserSummary = components["schemas"]["UserSummary"];

/**
 * The display names of the given people, by id. The services send ids only; the names belong to account. `settled` says
 * that the first answer or failure is there (or that there was nobody to ask for) and stays true from then on, so a
 * list waits for its names once and never disappears again. The last
 * answer stays while a new one is on its way and when it fails. An id without a name is not in the map. It asks again as
 * often as the inbox does. No retries: they would keep the list waiting for seconds, and the next poll asks anyway.
 */
export function useUserNames(ids: string[]): { names: ReadonlyMap<string, string>; settled: boolean } {
  const wanted = [...new Set(ids)].sort();
  const { data, isPending } = useQuery({
    queryKey: ["users", ...wanted],
    queryFn: () => api<UserSummary[]>(`/users?ids=${wanted.join(",")}`),
    enabled: wanted.length > 0,
    retry: false,
    refetchInterval: INBOX_POLL_MS,
  });

  const [settled, setSettled] = useState(false);
  const [known, setKnown] = useState<UserSummary[]>();
  if (data && data !== known) setKnown(data);

  const answered = wanted.length === 0 || !isPending;
  if (wanted.length > 0 && !isPending && !settled) setSettled(true);

  return { names: new Map((data ?? known)?.map((person) => [person.userId, person.displayName])), settled: settled || answered };
}
