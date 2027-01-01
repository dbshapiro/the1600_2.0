import { redirect } from "next/navigation";
import { getSession, login, safeNext } from "@/lib/auth";
import { googleConfig, passwordLoginOn } from "@/lib/google/config";

export const metadata = { title: "Admin login" };
export const dynamic = "force-dynamic"; // read the settings when the page is opened, not when the site is built

const ERRORS: Record<string, string> = {
  password: "Incorrect email or password.",
  "not-school": "That isn’t a school account. Try again and choose your school email.",
  "not-invited": "Your account doesn’t have access yet. Ask someone on the newspaper to invite this email address, or ask IT to add you to the group.",
  "group-unavailable": "The school’s list of editors can’t be checked right now. Try again in a few minutes.",
  "address-taken": "Another account here already uses your email address. Ask someone on the newspaper to remove it under People, then invite you again.",
  expired: "That sign-in took too long or was already used. Please try again.",
  cancelled: "Sign-in was cancelled.",
  google: "Google sign-in didn’t work. Try again, and tell IT if it keeps happening.",
};

// A server action: this function runs on the server when the form is submitted.
// No API route or client-side fetch code needed.
async function loginAction(formData: FormData) {
  "use server";
  const next = safeNext(String(formData.get("next") ?? ""));
  const ok = await login(String(formData.get("email") ?? ""), String(formData.get("password") ?? ""));
  redirect(ok ? next : `/admin/login?${new URLSearchParams({ error: "password", next })}`);
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  if (await getSession()) redirect("/admin");
  const { error, next: wanted } = await searchParams;
  const next = safeNext(wanted);
  const google = googleConfig();
  const message = error && (ERRORS[error] ?? ERRORS.google);

  const passwordForm = (
    <form action={loginAction} className="space-y-4">
      <input type="hidden" name="next" value={next} />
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
  );

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-100 px-4">
      <div className="w-full max-w-sm space-y-4 rounded-lg bg-white p-8 shadow">
        <h1 className="text-xl font-semibold">The 1600 · Admin</h1>
        {message && <p role="alert" className="rounded bg-red-50 p-2 text-sm text-red-700">{message}</p>}
        {google && (
          // A plain link, not <Link>: it leaves the site, so it must not be loaded ahead of time.
          <a
            href={`/api/auth/google/start?${new URLSearchParams({ next })}`}
            className="block w-full rounded bg-neutral-900 py-2 text-center text-white hover:bg-neutral-700"
          >
            Sign in with Google
          </a>
        )}
        {google && <p className="text-sm text-neutral-600">Use your school account ({google.domains.map((d) => `@${d}`).join(" or ")}).</p>}
        {!google && passwordForm}
        {google && passwordLoginOn() && (
          <details open={error === "password"} className="border-t pt-4 text-sm">
            <summary className="cursor-pointer text-neutral-600">Sign in with a password instead</summary>
            <div className="mt-4">{passwordForm}</div>
          </details>
        )}
      </div>
    </div>
  );
}
