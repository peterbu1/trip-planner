# Trip Planner

Group trips die in the chat because nobody wants to say "that's too expensive".
Here each friend tells their own agent privately, and the agents negotiate.

## Run it

Needs Node.js 26.

```sh
npm install
npm run demo
```

## Web app and database

`npm run dev` starts the web app. The group is saved in a database. With no
setup it uses PGlite and keeps files in `.data/`. Set `DATABASE_URL` to use
PostgreSQL instead. Migrations run on start.

## Sign-in

Sign-in uses [Better Auth](https://www.better-auth.com), an open-source library
that is free to use. Sessions live in our database. We store no passwords.
Pages and server actions with trip data check the session on the server, and
every user has their own trip. Settings has "Delete my account", which deletes
the user, sessions, linked accounts and all their trips. It does not revoke the
Google grant.

Two ways to sign in, each used only when its variables are set (see
`.env.example`):

- **Google** (free): needs a Google Cloud OAuth client with the redirect URI
  `<BETTER_AUTH_URL>/api/auth/callback/google`. Set `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET`.
- **Emailed links**: sent through [Resend](https://resend.com) with `fetch`
  (it has a free tier; check current limits). Set `RESEND_API_KEY` and
  `EMAIL_FROM`. In development without them, the link is printed in the server
  console. In production without them, emailed sign-in is off, and links are
  never printed.

Other secrets: `BETTER_AUTH_SECRET` (random, 32+ characters, required in
production) and `BETTER_AUTH_URL` (locally `http://localhost:3000`). See
`docs/hosting.md` for the production setup (Vercel and Neon, free plans) and
the secrets list. In production the app answers requests with an error until it has a 32+
character secret, an https `BETTER_AUTH_URL` and a `DATABASE_URL`.

`npm run e2e` starts the dev server with `EXPOSE_DEV_LINKS=1`, so tests can
read the emailed link from `/api/dev/last-link`. That route answers 404 in a
production build, and without the flag.

## What works today

A checker that enforces dates, budgets, beds and must-haves, and ranks up to
three plans by fairness. There are no agents yet. All sample data is made up.

## Tickets, in order

1. Explain why no plan works, without revealing whose limit caused it.
2. Add a friend agent interface and a scripted agent that concedes
   nice-to-haves.
3. Add a mediator that runs negotiation rounds between scripted agents.
4. Simulate 100 random groups and report how often a plan is found, how fair it
   is, and whether any budget leaks.
5. Add an agent backed by Claude behind the same interface.
