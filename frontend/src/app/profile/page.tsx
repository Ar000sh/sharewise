import { ProfileForm } from "@/components/ProfileForm";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";

export default function ProfilePage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6">
      <h1 className="text-4xl sm:text-5xl">Your profile</h1>
      <ProfileForm />
      <ThemeSwitcher />
      {/* A real form post, not fetch: the answer redirects to Keycloak's logout page, which a script cannot follow
          across origins. The full page load also drops all client state of the signed-out user. */}
      <form method="post" action="/api/auth/logout" className="pt-2">
        <button type="submit" className="btn-secondary w-full">
          Sign out
        </button>
      </form>
    </main>
  );
}
