"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { components } from "@/api/schema";
import { Avatar } from "@/components/Avatar";
import { ErrorBanner } from "@/components/ErrorBanner";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { api } from "@/lib/api";
import { useCurrentUserState, useUpdateCurrentUser } from "@/lib/currentUser";

type User = components["schemas"]["User"];

/** Shows the signed-in user's account details and lets them change their display name. */
export function ProfileForm() {
  const { user, error, reload } = useCurrentUserState();

  if (error && !user) {
    return <ErrorBanner error={error} onRetry={reload} />;
  }

  if (!user) {
    return <p className="text-muted">Loading…</p>;
  }

  return <ProfileFormBody key={user.userId} user={user} />;
}

function ProfileFormBody({ user }: { user: User }) {
  const updateCurrentUser = useUpdateCurrentUser();
  const queryClient = useQueryClient();

  const [displayName, setDisplayName] = useState(user.displayName);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>();

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setSaved(false);
      setError("Please enter a display name.");
      return;
    }
    if (trimmed === user.displayName) {
      setError(undefined);
      setSaved(false);
      return;
    }
    setBusy(true);
    setError(undefined);
    setSaved(false);
    try {
      const updated = await api<User>("/me", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ displayName: trimmed }),
      });
      updateCurrentUser(updated);
      setDisplayName(updated.displayName);
      await queryClient.invalidateQueries();
      setSaved(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card flex flex-col gap-5 p-6">
      <div className="flex items-center gap-3 border-b pb-5">
        <Avatar userId={user.userId} name={user.displayName} />
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-extrabold">{user.displayName}</p>
          <p className="truncate text-sm text-muted">@{user.username}</p>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="profile-display-name" className="font-bold">
          Display name
        </label>
        <input
          id="profile-display-name"
          aria-describedby="profile-display-name-hint"
          type="text"
          value={displayName}
          maxLength={100}
          disabled={busy}
          onChange={(e) => {
            setDisplayName(e.target.value);
            setSaved(false);
          }}
        />
        <p id="profile-display-name-hint" className="text-sm text-muted">
          Shown to other members in your groups. Changing it does not change how you sign in.
        </p>
      </div>

      <div className="flex flex-col gap-1 border-t pt-5">
        <span className="font-bold">Username</span>
        <p className="font-mono text-sm">@{user.username}</p>
        <p className="text-sm text-muted">
          Your sign-in name and what others use to invite you. It cannot be changed.
        </p>
      </div>

      <ThemeSwitcher embedded />

      <ErrorBanner error={error} />
      {saved && (
        <p role="status" className="font-bold text-positive">
          Display name updated.
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary">
          Save
        </button>
        <Link href="/" className="btn-secondary">
          Back to groups
        </Link>
      </div>
    </form>
  );
}
