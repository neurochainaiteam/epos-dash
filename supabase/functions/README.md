# Edge Functions

## `invite-user` — self-service user invites

Lets a signed-in **manager/owner** add a user to their EPOS dashboard. Supabase
emails the person a secure link; they click it and **choose their own password**
on the app's `/set-password` page, then land in with the role + branch assigned.
No one ever handles the service-role key in the browser.

### One-time setup (needs your Supabase login)

You need the Supabase CLI and to be logged in to the project
(`yxspuowrbydzgqhdhohx`). Nothing here runs from the anon/service keys alone —
deploying a function requires an account login.

```bash
# 1. Install + log in (once)
brew install supabase/tap/supabase
supabase login                       # opens the browser
supabase link --project-ref yxspuowrbydzgqhdhohx

# 2. Deploy the function
supabase functions deploy invite-user

# 3. (optional) default app URL for the invite redirect if the caller doesn't send one
supabase secrets set APP_URL=https://<your-deployed-app-url>
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected
by the platform automatically — you do **not** set those.

### Supabase dashboard config (Authentication → URL Configuration)

- **Site URL** and **Redirect URLs**: add your app origin **and**
  `https://<your-app-url>/set-password` (plus `http://localhost:3000/set-password`
  for local testing). The invite link's `redirectTo` must be allow-listed or
  Supabase rejects it.
- **Email**: the built-in email sender works for low volume. For branded, higher
  volume, set a custom SMTP provider under Authentication → Emails. You can also
  edit the **Invite user** email template there.

### Verify it end-to-end (do this once after deploy)

1. Sign in as a director (or manager).
2. Permissions → **Invite a user** → enter a name + a real inbox you control +
   role + branch → **Send invite**.
3. The invitee gets the email → clicks the link → lands on `/set-password` →
   sets a password → is redirected to sign-in → logs in and sees the dashboard
   scoped to the role/branch you chose.
4. Manager guard check: as a *manager*, confirm you cannot invite a director, and
   cannot invite to a branch you don't manage (the function returns 403).

Until deployed, the invite still adds the person to the roster list, but the
modal will show "the invite email didn't send" — that's the graceful fallback,
not a bug.

---

## Email delivery — Option A (now) vs Option B (before real clients)

Supabase Auth sends the invite email itself; you don't run a mail server. Which
*sender* it uses depends on config:

### Option A — built-in sender (default, no setup) — for testing
Works the moment `invite-user` is deployed, with **nothing to switch on**. Good
enough to test with your own inbox. Limits: **only a handful of invites/hour**,
sent from a generic Supabase address, and they **often land in spam**. Not for
onboarding real client teams.

### Option B — your own SMTP — before you hand this to clients
Removes both limits: invites go out **from your own domain**, reliably, at volume.
It also **unlocks the branded invite email** — Supabase blocks email-template
edits on the free tier *while* using the built-in sender, so the NeuroChain
template only takes effect once Custom SMTP is on. Both are applied together by
the one script below.

**What you do once (can't be scripted — sign-up + DNS):**

1. Pick a transactional email provider and get an SMTP username/password + host:
   - **Resend** or **Postmark** — easiest, generous free tiers, built for this
   - **SendGrid / Amazon SES** — higher volume
   - (Google Workspace SMTP works for low volume)
2. Verify your sending domain with that provider (add their DNS records — SPF /
   DKIM). This is what keeps you out of spam. On Resend: Domains → Add domain →
   copy the 3 DNS records into your domain's DNS → wait for "Verified".
3. From the provider, grab the **SMTP host, port, username, password** and pick a
   **sender email** on the verified domain (e.g. `info@neurochainai.co.uk`).

**Then it's one command** (`supabase/apply_smtp.mjs` — uses the `sbp_` token in
`.env.local`, same as the function deploy; no dashboard clicking):

```bash
cd "/Volumes/Usman's SSD/UAdesigns/Claude Projects/epos-dashboard"

SMTP_HOST=smtp.resend.com \
SMTP_PORT=465 \
SMTP_USER=resend \
SMTP_PASS=re_your_provider_key \
SMTP_SENDER_EMAIL=info@neurochainai.co.uk \
SMTP_SENDER_NAME="NeuroChain Ai" \
RATE_LIMIT_EMAIL=100 \
node supabase/apply_smtp.mjs
```

That single call, via the Supabase Management API:
- enables **Custom SMTP** with your provider creds (`external_email_enabled`),
- raises the auth email rate limit from the default **2/hour → 100/hour**
  (`rate_limit_email_sent`; tune with `RATE_LIMIT_EMAIL`),
- installs the branded **"Invite user"** subject + HTML from
  `supabase/email_templates/invite.html` (dark NeuroChain theme, gradient bar,
  bulletproof CTA — edit that file then re-run to tweak).

Add `--dry` to preview the payload (password redacted) without sending anything.
Run with **no** `SMTP_*` vars and it only tries the template — which the free
tier rejects until SMTP is on, so in practice run it *with* the creds.

**Finally, re-test:** invite a fresh address → the email now arrives from your
domain, branded, no spam, no per-hour cap.

Nothing in the app or the Edge Function changes between A and B — it's purely the
Supabase project's email config. Flip to B whenever you're ready to onboard real
clients.
