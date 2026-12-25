@AGENTS.md

# Trip Planner

A group trip planner where each friend has their own agent, and the agents
negotiate a plan everyone can live with. Phase 1 runs in the terminal with
simulated friends.

## Commands

- `npm run demo` prints the best plans for the sample group
- `npm run simulate -- --seed 1 --groups 100` simulates random groups and
  reports how negotiation compares with the solver
- `npm run dev` starts the web app on http://127.0.0.1:3000
- `npm run e2e` runs browser tests (Playwright)
- `npm run lint` and `npm run format` run Biome
- `npm run typecheck` checks types
- `npm run test` runs unit tests (Vitest)

## Layout

- `src/types.ts` holds the data shapes
- `src/solver.ts` enforces hard limits and ranks plans
- `src/mediator.ts` runs negotiation rounds between friend agents
- `src/agent.ts` holds the friend agent interface and the scripted agent
- `src/claude-agent.ts` holds the Claude-backed agent. Use it with
  `npm run demo -- --agent claude` (needs `ANTHROPIC_API_KEY`). It makes at
  most 200 model calls per run (claude-haiku-5-5), none for a stay that
  breaks a hard limit, and sends only a price level, nice-to-haves and the
  stay. The price level comes from the friend's whole-trip cost (stay plus
  extras), never item names or amounts. CLI only; `simulate` and the web app
  use the scripted agent.
- `src/cost.ts` works out what one friend pays for the whole trip: their
  share of the stay and shared items, per-person items, and the optional
  items they opted into. `src/cost-input.ts` checks typed-in cost items.
  A shared amount is the group total; a per-person amount is what each pays.
  Plans show only the common price, never one person's total.
- `src/sample.ts` holds made-up friends, stays and cost items
- `src/cli.ts` prints the result
- `src/simulate-groups.ts` makes seeded random groups; `src/measure.ts`
  measures and formats results; `src/simulation.ts` runs them;
  `src/simulate.ts` is the command
- `src/app/` holds the Next.js web pages; `e2e/` holds browser tests
- `src/server/` holds server-only code: the Drizzle schema, migrations
  (`npm run db:generate`), database connection, repository, and server
  actions. Browser code must not import it (a test checks this), except
  `src/server/actions.ts`. The browser gets `PublicState` from
  `src/public-state.ts`, never budgets or must-haves. Without `DATABASE_URL`
  it uses PGlite in `.data/` (git-ignored; `PGLITE_DATA_DIR` changes it).
  Tests use an in-memory database. The CLI stays database-free.
- Your details: each member has one entry per trip, saved with
  `saveMyDetailsAction` (budget, date ranges, must-haves, nice-to-haves,
  interests, ruled-out places, starting city). No action takes a member or
  entry id, so a call only reaches the caller's own entry; the name is the
  member's display name. `src/friend-input.ts` checks the input (limits live
  there). Only the budget, date ranges and starting city affect plans: a stay
  in an option works for a friend only if one range covers the option's whole
  dates, and the starting city picks the travel estimate that counts against
  their budget. Interests and ruled-out places are only stored. The group
  sees only whether a member has
  filled in (a budget and one range), plus the group's default city, which
  only the organizer sets. Entries with no member (the sample group, old
  entries, extras kept by the migration) stay in plans; the organizer can
  delete them and nobody can edit them. "Load sample group" and "Clear group"
  touch only those.
- Options: a trip holds up to 10 destination options (`trip_options`), each
  with a start and end date, styles, up to 20 stays, cost items and travel
  estimates, and each solved on its own (`PublicState.options`). Any member
  adds options, stays, costs and travel estimates. Whoever added a row, or
  the organizer, can edit or remove it (`checkChange` in
  `src/server/actions.ts`, backed by `findOwner`); rows with no author (the
  sample, migrated data) are the organizer's. Every lookup is scoped by the
  group's trip. Deleting an option deletes everything under it, after the
  page asks. `src/option-input.ts` checks typed-in options, stays, links and
  travel (limits live there). A stay is an estimate (a price range;
  `totalPrice` is the high end, `priceLow` the low) or a listing (link, name,
  price, beds, amenities); adding the listing to an estimate updates the same
  row. Budgets are checked at the high end. Estimate beds and amenities are
  optional: unknown ones are "unconfirmed" and never fail a plan. Stays take
  the option's dates (`Stay.dates`), never a date of their own; an option
  with no dates (migrated data) can be edited but no plan works until dates
  are set. Travel: one estimate per city (names compared ignoring case and
  spaces) counts at its high end against each friend's budget, using their
  starting city, else the group's default city, else none. It never shows in
  the group price or a per-friend total; the page only says "Travel not
  included" or "Travel estimates included" from the default city. Links must
  be http or https, shown with `rel="noopener noreferrer"`, and never fetched
  (`no-fetch.test.ts`). The CLI, `simulate` and the Claude agent still work
  on one option's stays at a time.
- Votes and messages (`src/server/votes.ts`, `src/vote-input.ts`): each
  member, the organizer included, has one vote for one option and can change
  or withdraw it until the organizer closes voting. The group sees totals
  only (`PublicOption.votes`); each member sees their own vote
  (`voting.myVoteOptionId`). `workable` is a boolean
  only. An option is marked "Not workable" only when it has dates, at least
  one stay and at least one friend's details, and no plan works; it can still
  be voted for. Closing makes the
  leader the winner, or, on a tie, the organizer picks from the tied options.
  After close, votes are locked and options cannot be added or deleted
  (stays, costs and travel can still change). The organizer can reopen:
  the winner clears, votes stay. Removing a member drops their vote. One
  message board per group: plain text, at most 1000 characters, five posts
  a minute per member; authors delete their own, the organizer any; a
  removed member's posts show "A former member". The group page polls
  `loadState` about every 15 seconds while visible and merges only votes and
  messages (`src/merge-live.ts`), so open forms and drafts are untouched.
- Groups: a group owns one trip, and a user can be in many groups.
  `src/server/groups.ts` holds groups, members, invite links (only a token
  hash is stored), the member cap and removal. Each function takes the user id
  and checks membership or the organizer role itself; a group the user is not
  in looks like one that does not exist. Pages are `/` (your groups),
  `/groups/[id]` and `/join/[token]`. `src/next-path.ts` checks the `next`
  return path on sign-in. Deleting the organizer deletes the group.

- Shared trip page: `/groups/[id]` is the one page friends use. Order: a
  coloured header (name, dates, "Who is in" with members only), options,
  voting, message board, then your details, the entries list, and organizer
  tools and invites. The trip has no date field: the header shows the
  winner's dates, else the span of all options (`src/trip-dates.ts`), else
  "Dates not set". Opening an invite link as an existing member goes straight
  to the page (`memberGroupForInvite`); everyone else still presses "Join
  group", so nothing joins on page load.

- AI suggestions (`src/server/ai/`, `docs/ai-suggestions.md`): any member
  asks for three destinations for typed dates; the server calls Gemini with
  plain `fetch` (`gemini.ts`, the only file that makes a request, pinned by
  `no-fetch.test.ts`) behind `SuggestionProvider`. The model gets only dates,
  deduplicated starting cities and interests, never names, budgets,
  must-haves, ruled-out places or messages. `checkSuggestion` validates the
  output in plain code; rows are saved as estimates with `ai_generated`, no
  author, and any member may change them (`findOwner`'s `ai`). Limits
  (`ai_usage` rows) apply only in production; the off switch, key and timeout
  always apply. The first request needs an "I'm 18 or older" confirmation.
  Tests use a fake provider; `AI_SUGGESTIONS_FAKE=1` (never in production) is
  for browser tests.
- Hosting: `docs/hosting.md` compares hosts and databases and has the owner's
  setup checklist (Vercel Hobby, Neon free). Production secrets live only in
  the host's settings. `productionProblems` (`src/server/auth-config.ts`)
  fails requests until they are valid. Migrations take a Postgres advisory lock, so
  two instances starting together are safe; `DATABASE_URL_UNPOOLED` is required when `DATABASE_URL` is pooled. `/privacy` is public; keep it in step with
  `src/server/schema.ts`. Its contact comes from `CONTACT_EMAIL`.

## Rules

- A friend's budget and private messages are never shown to the group or to
  another friend's agent.
- Required amenity names may be shown to the group, without saying who wants
  them.
- Hard limits (dates, budgets, beds, must-haves) are enforced by plain code.
  A language model may propose a plan, but never decides that it is valid.
- Node runs the TypeScript directly, so imports end in `.ts`. No `any`.
- Tests and sample data use made-up people only.
- Tests must not call a language model or the network.
- Add or update tests with every behavior change. Never weaken a test to make
  it pass.
- Do not edit `.github/`.
