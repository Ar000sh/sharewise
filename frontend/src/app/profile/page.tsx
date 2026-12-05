import { ProfileForm } from "@/components/ProfileForm";
import { SignOutButton } from "@/components/SignOutButton";

export default function ProfilePage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6">
      <h1 className="text-4xl sm:text-5xl">Your profile</h1>
      <ProfileForm />
      <div className="pt-2">
        <SignOutButton />
      </div>
    </main>
  );
}
