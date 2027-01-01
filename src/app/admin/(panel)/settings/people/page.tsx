import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { readGoogleConfig } from "@/lib/google/config";
import { groupMembers } from "@/lib/google/group";
import { canRemove } from "@/lib/people";
import { PageHeader, card } from "@/components/admin/ui";
import { PeopleEditor } from "./PeopleEditor";

export const metadata = { title: "People" };
export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const me = await requireAdmin();
  const { config, missing } = readGoogleConfig(process.env);
  const [users, group] = await Promise.all([
    db.user.findMany({ orderBy: { email: "asc" }, include: { invitedBy: { select: { name: true } } } }),
    groupMembers(),
  ]);
  const nameOf = (email: string) => users.find((u) => u.email === email)?.name;
  const day = (d: Date | null) => d?.toLocaleDateString("en-US", { dateStyle: "medium" }) ?? null;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="People" />
      {!config && (
        <div className={`${card} space-y-2 p-4 text-sm`}>
          <p className="font-medium">Google sign-in isn’t set up yet.</p>
          <p>
            Once it is, you can invite people from your school here, and IT can manage access with a Google Group. The
            steps for IT are in <code>docs/GOOGLE-SIGN-IN.md</code>, which comes with the site’s code.
          </p>
          {missing.length > 0 && <p className="text-amber-700">Still missing from the server’s settings: {missing.join(", ")}.</p>}
        </div>
      )}
      {config && (
        <PeopleEditor
          domains={config.domains}
          signInUrl={`${config.siteUrl}/admin/login`}
          invited={users
            .filter((u) => u.access === "INVITE")
            .map((u) => ({
              id: u.id,
              email: u.email,
              name: u.name === u.email ? "" : u.name,
              invitedBy: u.invitedBy?.name ?? null,
              lastSignIn: day(u.lastSignInAt),
              removable: canRemove(me, u),
            }))}
        />
      )}
      {config?.group && (
        <section className="space-y-2">
          <h2 className="font-semibold">In the Google Group ({group.members.length})</h2>
          <p className="text-sm text-neutral-600">
            IT adds and removes these people in <strong>{config.group}</strong>. Changes reach this site within about 5
            minutes.
          </p>
          {group.error && (
            <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">
              The group can’t be read right now{group.members.length > 0 && ", so this is the last list that worked"}. For
              IT, Google says: {group.error}
            </p>
          )}
          {group.members.length > 0 && (
            <ul className={`${card} divide-y text-sm`}>
              {group.members.map((email) => (
                <li key={email} className="px-4 py-2">
                  {nameOf(email) && nameOf(email) !== email && <span className="font-medium">{nameOf(email)} </span>}
                  <span className="text-neutral-600">{email}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
