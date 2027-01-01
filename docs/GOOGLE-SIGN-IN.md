# Google sign-in for the admin (for tech team)

Editors sign in with their school Google account. Two kinds of people get in:

- **Members of a Google Group you choose.** You add and remove them in Google,
  not here. Removing someone ends their access within about 5 minutes, even if
  they're signed in.
- **People invited in Admin → People** by a student whose role allows it from the 1600, for minimal future work for the tech team. Only
 school email addresses can be invited.

## Roles

What someone can do depends on their role, from most to least powerful:

| Role | Can |
|---|---|
| **Quettaadmin** | own the site: everything below, change anyone's role, remove anyone who was invited, and edit the AI settings. For the 1600's web managers (there can be multiple) |
| **Edit and sharing** | nearly the same: invite people, change or remove anyone except quettaadmins, and edit the AI settings |
| **Site editor** | change the design of the whole site, and everything below, but not invite anyone |
| **Homepage and article editor** | write, import and publish articles, and arrange the homepage |
| **View unpublished drafts only** | read unpublished articles and nothing else |

- The `ADMIN_EMAIL` password login starts as a quettaadmin.
- Group members start with **Edit and sharing**. A quettaadmin can change that in
  Admin → People, even before they first sign in.
- Role changes work right away. Nobody can change their own role, so there is
  always a quettaadmin left.

## Part 1: sign-in

1. In the [Google Cloud console](https://console.cloud.google.com), create a
   project **inside the school's organization**.
2. Under **Google Auth Platform**, set up the consent screen and choose
   **Internal** as the audience, which limits it to school accounts.
3. Create an OAuth client of type **Web application** with this authorized
   redirect URI, using the site's real address:

   `https://YOUR-SITE/api/auth/google/callback`

4. Put these in the server's settings (`.env`):

   ```sh
   SITE_URL=https://YOUR-SITE
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_DOMAIN=your-school.org    # several: school.org,students.school.org
   COOKIE_SECURE=true               # the site must use https
   ```

Restart the site. Invitations work now. Stop here if you don't want a group.

## Part 2: the Google Group

The site reads the group's member list as a service account (a Google login for
a program). It needs no domain-wide delegation and can't change anything.

1. In the same Cloud project, turn on the **Cloud Identity API**.
2. Create a **service account**, then a **JSON key** for it. If key creation is
   blocked, your organization has the `iam.disableServiceAccountKeyCreation`
   policy on, and this project needs an exception.
3. In the [Google Admin console](https://admin.google.com), go to **Account →
   Admin roles → Groups Reader** and assign the role to the service account's
   email address.
4. Create the group, for example `the1600-editors@your-school.org`. Keep it so
   that **only IT or owners can add members**: anyone who can join the group can
   edit the site.
5. Save the key where only the server can read it, and add to `.env`:

   ```sh
   GOOGLE_GROUP=the1600-editors@your-school.org
   GOOGLE_SERVICE_ACCOUNT=/path/to/key.json    # or the JSON itself, on one line
   ```

   With Docker, put the file in a folder named `secrets` next to
   `docker-compose.yml` and use `GOOGLE_SERVICE_ACCOUNT=/run/the1600/key.json`.

Restart the site, sign in, and open **Admin → People**. It lists the group's
members, or shows the error Google gave.

## Part 3: turn off the password login

The `ADMIN_EMAIL` / `ADMIN_PASSWORD` login is a backup for when Google sign-in
breaks. Once Google works, sign in with it once and make at least one Google
account a quettaadmin. Then either choose a strong password or turn it off:

```sh
PASSWORD_LOGIN=off
```

If you're ever locked out, remove that line and restart. If everyone who was a
quettaadmin has left, run this on the server to make someone else one:

```sh
npm run quettaadmin -- name@your-school.org
```

## Good to know

- These settings are only on the server, so nobody can change who gets in from
  the admin pages.
- Groups inside the group count too.
- If someone is in the group and was also invited, the group decides
  whether they get in. Anyone who can invite could invite them again after you
  remove them, so check Admin → People too if someone must stay out.
- If Google can't be reached, people from the group keep access for up to 24
  hours, based on the last list. A restart during an outage forgets that list.
- Logins last two weeks. Suspending someone's Google account doesn't sign them
  out here; removing them from the group or from Admin → People does.
- Accounts aren't included in the site's backups.

Code: `src/lib/people.ts` (who gets in), `src/lib/roles.ts` (what they can do), `src/lib/google/` (talking to Google).
