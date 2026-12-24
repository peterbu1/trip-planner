@AGENTS.md

# Trip Planner

A group trip planner where each friend has their own agent, and the agents
negotiate a plan everyone can live with. Phase 1 runs in the terminal with
simulated friends.

## Commands

- `npm run demo` prints the best plans for the sample group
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
- `src/sample.ts` holds made-up friends and stays
- `src/cli.ts` prints the result
- `src/app/` holds the Next.js web pages; `e2e/` holds browser tests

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
