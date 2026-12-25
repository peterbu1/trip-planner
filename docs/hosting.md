# Hosting

Checked 2026-12-25. Several figures come from search summaries: **verify
before relying** on any number here.

## Comparison

### App hosts

| Host         | Free tier                                                          | Catch                                                                                  | Source                                                                                  |
| ------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Vercel Hobby | Free; about 100 GB fast data transfer a month (third-party figure) | Non-commercial personal use only; features pause when limits are exceeded; no sleeping | https://vercel.com/docs/plans/hobby, https://vercel.com/docs/limits/fair-use-guidelines |
| Render free  | 750 instance hours                                                 | Sleeps after 15 idle minutes, about 1 minute to wake                                   | https://render.com/docs/free                                                            |
| Fly.io       | No dependable free tier for new accounts (sources conflict)        | Pay as you go                                                                          | https://fly.io/pricing/                                                                 |

### Postgres

| Database                     | Free tier                                                                            | Catch                                                               | Source                            |
| ---------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------- |
| Neon free                    | 100 CU-hours and 1 GB storage per project, 5 GB network transfer; no overage billing | Scales to zero after 5 idle minutes; resumes in well under a second | https://neon.com/pricing          |
| Supabase free                | 500 MB database, 2 active projects                                                   | Pauses after 7 days of low activity                                 | https://supabase.com/docs/pricing |
| Render Postgres (host's own) | 1 GB                                                                                 | Expires after 30 days (14-day grace); no backups                    | https://render.com/docs/free      |

## Choice

**Vercel Hobby for the app and Neon free for Postgres.**

- Vercel does not sleep the site, and Next.js server actions run there as
  they are. Render's free site sleeps and its free database expires.
- Neon's free database does not expire, resumes quickly, and never bills for
  overage. Supabase pauses after a week of quiet, which suits a trip app
  badly.
- Limits: Hobby is for non-commercial personal use. The app is a hobby
  project for friends; move to a paid plan if that changes. The owner can
  change this choice before creating any account.

Anyone with a sign-in can use the app (see `/privacy`).

## How it fits together

- The app uses the `postgres` driver. Use the **pooled** Neon string (host
  contains `-pooler`) as `DATABASE_URL`. The app then turns off prepared
  statements (the pooler runs in transaction mode) and keeps at most 5
  connections per instance.
- Migrations run on the first request after a deploy. They take a Postgres
  advisory lock on a dedicated connection, so two serverless instances
  starting together are safe: the second waits, then finds nothing to apply.
  Session locks need a direct connection, so with a pooled `DATABASE_URL` you
  must set `DATABASE_URL_UNPOOLED` to Neon's non-pooled string.
- In production, requests fail if `BETTER_AUTH_SECRET` is shorter than 32
  characters, `DATABASE_URL` is missing, `DATABASE_URL_UNPOOLED` is missing
  beside a pooled address, or `BETTER_AUTH_URL` is not a bare https address.
- `ANTHROPIC_API_KEY` is not needed: the web app uses the scripted agent.

## Secrets

Set these only in Vercel's project settings (Environment Variables,
Production). Never commit them.

| Name                                       | Needed             | Notes                                                                             |
| ------------------------------------------ | ------------------ | --------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                       | yes                | Random, 32+ characters (`openssl rand -base64 32`)                                |
| `BETTER_AUTH_URL`                          | yes                | The Vercel production URL, https, no trailing slash                               |
| `DATABASE_URL`                             | yes                | Neon pooled connection string                                                     |
| `DATABASE_URL_UNPOOLED`                    | yes                | Neon direct connection string, for migrations                                     |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | for Google sign-in | Add redirect URI `<url>/api/auth/callback/google` to the existing OAuth client    |
| `RESEND_API_KEY`, `EMAIL_FROM`             | optional           | Emailed links need a verified domain                                              |
| `CONTACT_EMAIL`                            | optional           | Shown on `/privacy`. Without it the page says to contact whoever invited you      |
| `GEMINI_API_KEY`                           | for AI suggestions | Google AI Studio key. Without it the feature is off. See `docs/ai-suggestions.md` |

A pooled address is recognized only by `-pooler` in its host name, as Neon
names it. Another provider's pooler would not be detected.

No custom domain: use the default `*.vercel.app` URL.

## AI suggestions and region

AI destination suggestions use Google's Gemini API on the **free tier**.
Google's terms for that tier (checked 2026-12-25, so verify them): content
is used to improve Google products and may be read by people; users must be
18 or older; and users in the **EEA, Switzerland and the United Kingdom may
only be served with a paid account**. This app does not detect a user's
region. If anyone in those regions will use it, either turn the feature off
(`AI_SUGGESTIONS_ENABLED=false`) or move the key to a paid account. See
`docs/ai-suggestions.md`.

## Owner checklist (first time)

1. Create a Neon account and a project. Copy the pooled and direct
   connection strings.
2. Create a Vercel Hobby account. Import the GitHub repository. Framework:
   Next.js; production branch: `main`.
3. In Project Settings, Environment Variables, add the secrets above for
   Production. Deploy once to get the URL; pages that need sign-in or
   data will show errors on this first deploy. Set `BETTER_AUTH_URL` to the
   URL and redeploy.
4. In the Google Cloud console, add `<url>/api/auth/callback/google` to the
   OAuth client's redirect URIs.
5. Deploy only after CI passes: in the Vercel project, open Settings, Git
   and turn on Deployment Checks, requiring the GitHub Actions job `checks`
   (workflow "CI") before production is promoted. Confirm Deployment Checks
   are available on Hobby; if not, add a deploy job by hand that runs only
   after CI passes (this repository's `.github/` is not edited by the
   assistant).
6. Open the URL, sign in, create a group, and check `/privacy`.

## Runbook

- **Deploy**: merge to `main`. Vercel builds, waits for the CI check, then
  promotes to production. A failing CI run blocks the promotion.
- **Migrations**: automatic on the first request. Add them with
  `npm run db:generate` and commit the files.
- **Rollback**: in Vercel, Deployments, pick the last good one, Promote to
  Production. Migrations are not undone, so write them to stay compatible
  with the previous version.
- **Delete everything**: delete the Vercel project, then the Neon project,
  then remove the redirect URI from the Google client. Users can delete
  their own data from Settings.
