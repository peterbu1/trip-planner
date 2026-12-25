# AI destination suggestions

A member can ask the app for three destination suggestions. They are added
next to the options friends typed, marked **AI**, with a short pitch and
**estimated** prices (not live prices) in US dollars. Members can edit or
remove any of it.

## How the model is called

- Only from the server (`src/server/ai/`). The browser calls the server
  action `suggestDestinationsAction` and receives the normal page state.
- Provider: Google Gemini API, free tier, model `gemini-3.5-flash-lite`
  (override with `GEMINI_MODEL`). The provider sits behind the small
  `SuggestionProvider` interface in `provider.ts`, so it can be swapped.
- Plain `fetch` (no package): `POST
https://generativelanguage.googleapis.com/v1beta/interactions` with headers
  `x-goog-api-key`, `Content-Type: application/json`, `Api-Revision:
2026-05-20`, and body `{model, input, response_format: {type: "text",
mime_type: "application/json", schema}}`. This is the only place the server
  makes a request (a test pins it to this fixed host).
- The raw response shape was **not verified** against a real call. The
  provider looks for the answer in `outputs[].text`, `output_text` and
  `candidates[].content.parts[].text`, and fails with a plain message if none
  holds JSON.
- A timeout (20 s, `AI_TIMEOUT_MS`) aborts the call. A call that fails with an error is not counted
  against the limits. A timed-out or unusable answer is counted, because the
  call may have used the free allowance.
- The key is read from `GEMINI_API_KEY` at call time. It is never logged,
  stored or sent anywhere but Google's header. The prompt is not logged.
- Off switch: `AI_SUGGESTIONS_ENABLED=false`. With no key, or off, the page
  shows a clear message in place of the button.

## What is sent

Only: the start and end date typed in the request form, the starting cities
(each listed once, sorted, with no names and no counts; the group's default
city is always included, as it is public), and general interests (each once,
lower-case, sorted), plus how many suggestions to give.

Never sent: names, emails, budgets, must-haves, nice-to-haves, ruled-out
places, messages, group or user ids. A test pins the exact payload.
Cities or interests that look like links or markup are left out.

The group cannot tell who starts where or who likes what: nothing links a
city or interest to a person. The suggested travel rows do list the starting
cities, because the issue asks for travel from each one; the set of cities is
shown, never which member uses which.

## What is checked

Plain code checks every suggestion before saving it (`checkSuggestion`):
text lengths and no links or markup; prices are whole dollars with
`0 < low <= high` and sane caps; dates are the ones requested; travel rows
are kept only for cities that were sent; repeats of an existing option are
dropped. A bad suggestion is dropped and the member is told how many. The
stay, travel and costs become ordinary estimate rows, so the hard-limit
solver (budgets, dates, beds, must-haves) still decides which plans work. A
model never decides that a plan is valid.

Food and activities become per-person cost items at the high end of the
range; the range is in the item name.

## Limits (production only)

| Limit                       | Default | Variable               |
| --------------------------- | ------- | ---------------------- |
| Requests per group per day  | 3       | `AI_GROUP_DAILY_LIMIT` |
| Requests per group in total | 10      | `AI_GROUP_TOTAL_LIMIT` |
| Requests per day, whole app | 50      | `AI_APP_DAILY_LIMIT`   |

Days are UTC. Outside production (`NODE_ENV` is not `production`) there is no
app limit, but the off switch and timeout still apply. Each request adds up
to three options, never past the cap of ten per group. A member must confirm
"I'm 18 or older" before their first request (stored on the server).

## Cost per group

On the free tier the cost is **$0**. A request sends a few hundred tokens and
gets back roughly 1,500 or fewer, so a group's limit of 10 requests is small
next to any free-tier quota. The app-wide limit of 50 a day keeps the whole
site inside it. Check Google's current free-tier quotas and terms; this
estimate is not from a measured call. On a paid account, expect well under
one US cent per request for a Flash-Lite class model (verify current prices).

## Terms to know

Free tier: content is used to improve Google products and may be read by
people; users must be 18+; users in the EEA, Switzerland and the UK may only
be served with a paid account (see `docs/hosting.md`). `/privacy` says the
first two.

## Owner checklist: one real request after adding the key

1. Create a key in Google AI Studio. Put it in Vercel's Production
   environment variables as `GEMINI_API_KEY`. Redeploy.
2. Open a group, find "Not sure where to go?", enter dates, tick "I'm 18 or
   older" and press Suggest destinations.
3. Expect three options marked AI, each with a pitch, a stay estimate, travel
   for each starting city, and food and activities costs.
4. If it says "unexpected answer", the response shape differs from what the
   code expects: send a maintainer the response shape (not your key) so
   `answerTexts` in `src/server/ai/gemini.ts` can be fixed.
5. If it says the service could not be reached, check the key, the model name
   and Google's quota.
6. Confirm nothing was logged with the key or prompt, then optionally lower
   the limits with the variables above.

## Tests

Unit tests use a fake provider and a stubbed `fetch`; none touches the
network. Browser tests set `AI_SUGGESTIONS_FAKE=1`, which uses a built-in fake
and is ignored when `NODE_ENV=production`.
