import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { passwordLoginOn, readGoogleConfig } from "@/lib/google/config";
import { groupMembers } from "@/lib/google/group";
import { canManage, canRemove, GROUP_ROLE, ROLES, rolesToGive } from "@/lib/roles";
import { PageHeader, card } from "@/components/admin/ui";
import { PeopleEditor, type Person } from "./PeopleEditor";

export const metadata = { title: "People" };
export const dynamic = "force-dynamic";

export default async function PeoplePage() {
  const me = await requireAdmin("EDIT_SHARE");
  const { config, missing } = readGoogleConfig(process.env);
  const [users, group] = await Promise.all([
    db.user.findMany({ orderBy: { email: "asc" }, include: { invitedBy: { select: { name: true } } } }),
    groupMembers(),
  ]);
  const day = (d: Date | null) => d?.toLocaleDateString("en-US", { dateStyle: "medium" });
  const seen = (d: Date | null) => (d ? `last signed in ${day(d)}` : "hasn’t signed in yet");
  const person = (u: (typeof users)[number], note: string): Person => ({
    id: u.id,
    email: u.email,
    name: u.name === u.email ? "" : u.name,
    role: u.role,
    note,
    you: u.id === me.userId,
    canChange: canManage(me, u),
    canRemove: canRemove(me, u),
  });

  const inGroup = new Set(group.members);
  const password = users.filter((u) => u.passwordHash);
  const invited = config ? users.filter((u) => u.access === "INVITE" && !u.passwordHash && !inGroup.has(u.email)) : [];
  const members = group.members
    .filter((email) => !password.some((u) => u.email === email))
    .map((email): Person => {
      const u = users.find((x) => x.email === email);
      if (u) return person(u, seen(u.lastSignInAt));
      return { id: email, email, name: "", role: GROUP_ROLE, note: seen(null), you: false, canChange: me.role === "QUETTAADMIN", canRemove: false };
    });
  const owners = [...password, ...invited, ...users.filter((u) => u.access === "GROUP" && !u.passwordHash && inGroup.has(u.email))].filter((u) => u.role === "QUETTAADMIN");

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="People" />
      {!config && (
        <div className={`${card} space-y-2 p-4 text-sm`}>
          <p className="font-medium">Google sign-in isn’t set up yet.</p>
          <p>
            Once it is, you can invite people from your school here and choose what each of them can do. IT can also give
            people access with a Google Group. The steps for IT are in <code>docs/GOOGLE-SIGN-IN.md</code>, which comes
            with the site’s code.
          </p>
          {missing.length > 0 && <p className="text-amber-700">Still missing from the server’s settings: {missing.join(", ")}.</p>}
        </div>
      )}
      <details className={`${card} p-4 text-sm`}>
        <summary className="cursor-pointer font-medium">What each role can do</summary>
        <dl className="mt-3 space-y-2">
          {ROLES.map((r) => (
            <div key={r.id}>
              <dt className="font-medium">{r.label}</dt>
              <dd className="text-neutral-600">{r.about}</dd>
            </div>
          ))}
        </dl>
      </details>
      {config && me.role === "QUETTAADMIN" && owners.length < 2 && (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          You’re the only quettaadmin. Before you leave the newspaper, give someone else that role so the site still has an owner.
        </p>
      )}
      <PeopleEditor
        invites={config ? { domains: config.domains, signInUrl: `${config.siteUrl}/admin/login` } : null}
        roles={rolesToGive(me.role)}
        lists={[
          ...(config
            ? [{
                title: "Invited",
                about: me.role === "QUETTAADMIN" ? "You can change or remove anyone here." : "You can change or remove the people you invited.",
                empty: "Nobody has been invited yet.",
                people: invited.map((u) => person(u, `${u.invitedBy ? `invited by ${u.invitedBy.name}` : "invited"} · ${seen(u.lastSignInAt)}`)),
              }]
            : []),
          ...(config?.group
            ? [{
                title: "In the Google Group",
                about: `IT adds and removes these people in ${config.group}. Changes reach this site within about 5 minutes. Only a quettaadmin can change their roles.`,
                empty: "",
                error: group.error
                  ? `The group can’t be read right now${group.members.length > 0 ? ", so this is the last list that worked" : ""}. For IT, Google says: ${group.error}`
                  : undefined,
                people: members,
              }]
            : []),
          {
            title: "Password login",
            about: passwordLoginOn() ? "Signs in with a password instead of Google." : "Turned off on the server, so this can’t be used to sign in.",
            empty: "There isn’t one.",
            people: password.map((u) => person(u, "")),
          },
        ]}
      />
    </div>
  );
}
