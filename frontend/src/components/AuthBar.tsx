"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { useCurrentUser } from "@/lib/currentUser";

/** Header part that shows who is signed in, links to their profile and signs them out. */
export function AuthBar() {
  const user = useCurrentUser();
  const pathname = usePathname();

  if (!user) return null;

  const onProfile = pathname === "/profile";

  return (
    <div className="ml-auto flex flex-wrap items-center justify-end gap-3 text-sm">
      <Link
        href="/profile"
        aria-current={onProfile ? "page" : undefined}
        aria-label={`Profile: ${user.displayName}`}
        className={`inline-flex min-h-11 items-center gap-2 rounded-full pr-3 pl-1 font-bold ${onProfile ? "bg-surface-2" : ""}`}
      >
        <Avatar userId={user.userId} name={user.displayName} />
        <span className="hidden sm:inline">{user.displayName}</span>
      </Link>
      {/* A real form post, not fetch: the answer redirects to Keycloak's logout page, which a script cannot follow
          across origins. The full page load also drops all client state of the signed-out user. */}
      <form method="post" action="/api/auth/logout">
        <button type="submit" className="btn-secondary">
          Sign out
        </button>
      </form>
    </div>
  );
}
