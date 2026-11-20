import { redirect } from "next/navigation";

// Only one settings page so far.
export default function SettingsIndex() {
  redirect("/admin/settings/ai");
}
