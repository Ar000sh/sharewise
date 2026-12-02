"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { useCurrentUser } from "@/lib/currentUser";

/** Header part that shows who is signed in and links to their profile. */
export function AuthBar() {
  const user = useCurrentUser();
  const pathname = usePathname();

  if (!user) return null;

  const onProfile = pathname === "/profile";

  return (
    <div className="ml-auto flex items-center justify-end text-sm">
      <Link
        href="/profile"
        aria-current={onProfile ? "page" : undefined}
        aria-label={`Profile: ${user.displayName}`}
        className={`inline-flex min-h-11 items-center gap-2 rounded-full pr-3 pl-1 font-bold ${onProfile ? "bg-surface-2" : ""}`}
      >
        <Avatar userId={user.userId} name={user.displayName} />
        <span className="hidden sm:inline">{user.displayName}</span>
      </Link>
    </div>
  );
}
