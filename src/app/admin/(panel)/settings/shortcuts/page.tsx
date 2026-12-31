import { requireAdmin } from "@/lib/auth";
import { ShortcutsForm } from "./ShortcutsForm";

export const metadata = { title: "Keyboard shortcuts" };

export default async function ShortcutsPage() {
  await requireAdmin();
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Keyboard shortcuts</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Click a shortcut, then press the keys you want. Changes save right away and only affect your own login.
        </p>
      </div>
      <ShortcutsForm />
    </div>
  );
}
