import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin, logout } from "@/lib/auth";
import { AdminNav } from "@/components/admin/AdminNav";
import { ShortcutsProvider } from "@/components/admin/Shortcuts";
import { db } from "@/lib/db";
import { roleLabel } from "@/lib/roles";
import { readCustom } from "@/lib/shortcuts/keys";

export const metadata = { title: "Admin" };

async function logoutAction() {
  "use server";
  await logout();
  redirect("/admin/login");
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin("VIEW_DRAFTS");
  const user = await db.user.findUnique({ where: { id: session.userId }, select: { shortcuts: true } });
  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 font-sans md:flex">
      <aside className="md:w-56 md:min-h-screen border-b md:border-b-0 md:border-r bg-white">
        <div className="p-4 border-b">
          <Link href="/admin" className="font-semibold">The 1600 · Admin</Link>
          <p className="text-xs text-neutral-500 mt-1 truncate">{session.email}</p>
          <p className="text-xs text-neutral-500">{roleLabel(session.role)}</p>
        </div>
        <AdminNav role={session.role} />
        <div className="p-4 border-t space-y-2 text-sm">
          <a href="/" target="_blank" className="block text-neutral-600 hover:underline">View site ↗</a>
          <form action={logoutAction}>
            <button className="text-neutral-600 hover:underline">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-4 md:p-8">
        <ShortcutsProvider custom={readCustom(user?.shortcuts)}>{children}</ShortcutsProvider>
      </main>
    </div>
  );
}
