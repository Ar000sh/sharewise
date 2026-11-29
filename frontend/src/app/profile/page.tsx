import { ProfileForm } from "@/components/ProfileForm";

export default function ProfilePage() {
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6">
      <h1 className="text-3xl">Your profile</h1>
      <ProfileForm />
    </main>
  );
}
