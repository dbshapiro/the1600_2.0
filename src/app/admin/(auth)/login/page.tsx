import { redirect } from "next/navigation";
import { login, getSession } from "@/lib/auth";

export const metadata = { title: "Admin login" };

// A server action: this function runs on the server when the form is submitted.
// No API route or client-side fetch code needed.
async function loginAction(formData: FormData) {
  "use server";
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/admin");
  const ok = await login(email, password);
  if (!ok) redirect(`/admin/login?error=1&next=${encodeURIComponent(next)}`);
  // Only allow redirects within the admin area (prevents open-redirect tricks).
  redirect(next.startsWith("/admin") ? next : "/admin");
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  if (await getSession()) redirect("/admin");
  const { error, next } = await searchParams;
  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-100 px-4">
      <form action={loginAction} className="w-full max-w-sm rounded-lg bg-white p-8 shadow space-y-4">
        <h1 className="text-xl font-semibold">The 1600 · Admin</h1>
        {error && <p className="rounded bg-red-50 p-2 text-sm text-red-700">Incorrect email or password.</p>}
        <input type="hidden" name="next" value={next ?? "/admin"} />
        <label className="block text-sm">
          Email
          <input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <label className="block text-sm">
          Password
          <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <button className="w-full rounded bg-neutral-900 py-2 text-white hover:bg-neutral-700">Sign in</button>
      </form>
    </div>
  );
}
