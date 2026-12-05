"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";

/**
 * Signs out only after a confirmation dialog on `/profile`, so a user can cancel before ShareWise drops the session
 * cookie and sends them to Keycloak's logout page.
 */
export function SignOutButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary w-full">
        Sign out
      </button>
      {open && (
        <Dialog title="Sign out?" onClose={() => setOpen(false)}>
          <p>You will be signed out of ShareWise on this device.</p>
          {/* A real form post, not fetch: the answer redirects to Keycloak's logout page, which a script cannot follow
              across origins. The full page load also drops all client state of the signed-out user. */}
          <form method="post" action="/api/auth/logout" className="flex flex-wrap gap-3">
            <button type="submit" className="btn-primary">
              Sign out
            </button>
            <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
              Cancel
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
