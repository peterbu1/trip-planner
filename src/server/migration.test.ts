import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

const folder = join(process.cwd(), "src", "server", "migrations");

// Runs the migration files whose numbers are in [from, to].
async function run(client: PGlite, from: number, to: number): Promise<void> {
  const files = (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .filter((name) => Number(name.slice(0, 4)) >= from)
    .filter((name) => Number(name.slice(0, 4)) <= to)
    .sort();
  for (const file of files) {
    const text = await readFile(join(folder, file), "utf8");
    for (const statement of text.split("--> statement-breakpoint")) {
      await client.exec(statement);
    }
  }
}

it("moves an existing trip into a group, keeping its data", async () => {
  const client = new PGlite("memory://");
  try {
    // The database as it was before groups, with made-up data in it.
    await run(client, 0, 2);
    await client.exec(`
      insert into "user" (id, name, email)
        values ('u1', 'Olive', 'olive@example.test');
      insert into trips (id, user_id, name, destination)
        values (7, 'u1', 'Lake week', 'Lake');
      insert into friends (id, trip_id, name, max_budget,
          available_weekends, must_haves, nice_to_haves)
        values (1, 7, 'Robin', 500, '{June 12}', '{}', '{}');
      insert into stays (trip_id, name, weekend, total_price, beds, amenities)
        values (7, 'Cabin', 'June 12', 900, 6, '{}');
      insert into cost_items (id, trip_id, name, category, amount,
          per_person, optional)
        values (1, 7, 'Ski pass', 'activity', 80, true, true);
      insert into friend_cost_opt_ins (friend_id, cost_item_id) values (1, 1);
    `);

    await run(client, 3, 9999);

    const { rows } = await client.query(`
      select t.name as trip, g.organizer_id, m.user_id as member,
             f.name as friend, f.added_by, s.name as stay, c.name as cost,
             o.friend_id as opted_in
      from trips t
      join groups g on g.id = t.group_id
      join group_members m on m.group_id = g.id
      join friends f on f.trip_id = t.id
      join stays s on s.trip_id = t.id
      join cost_items c on c.trip_id = t.id
      join friend_cost_opt_ins o on o.cost_item_id = c.id
    `);
    expect(rows).toEqual([
      {
        trip: "Lake week",
        organizer_id: "u1",
        member: "u1",
        friend: "Robin",
        added_by: "u1",
        stay: "Cabin",
        cost: "Ski pass",
        opted_in: 1,
      },
    ]);
  } finally {
    await client.close();
  }
}, 30_000);
