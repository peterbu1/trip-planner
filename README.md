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
