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

it("adds votes and messages to a populated database without losing data", async () => {
  const client = new PGlite("memory://");
  try {
    await run(client, 0, 6);
    await client.exec(`
      insert into "user" (id, name, email) values
        ('u1', 'Olive', 'olive@example.test'),
        ('u2', 'Bee', 'bee@example.test');
      insert into groups (id, name, organizer_id) values ('g1', 'Lake', 'u1');
      insert into group_members (group_id, user_id) values
        ('g1', 'u1'), ('g1', 'u2');
      insert into trips (id, group_id, name, destination)
        values (7, 'g1', 'Lake week', 'Lake');
      insert into trip_options (id, trip_id, destination, start_date,
          end_date, created_by)
        values (3, 7, 'Lake', '2027-06-12', '2027-06-14', 'u2');
      insert into stays (option_id, name, total_price, beds, amenities)
        values (3, 'Cabin', 900, 6, '{parking}');
      insert into friends (id, trip_id, name, added_by, max_budget,
          available_weekends, must_haves, nice_to_haves, date_ranges)
        values (1, 7, 'Bee', 'u2', 500, '{}', '{}', '{}',
          '{2027-06-01/2027-06-30}');
    `);

    await run(client, 7, 9999);

    // Existing rows are untouched, and voting starts open with no winner.
    const trip = await client.query(
      "select name, voting_closed_at, winner_option_id from trips",
    );
    expect(trip.rows).toEqual([
      { name: "Lake week", voting_closed_at: null, winner_option_id: null },
    ]);
    const kept = await client.query(`
      select o.destination, s.name as stay, f.name as friend
      from trip_options o join stays s on s.option_id = o.id
      join friends f on f.trip_id = o.trip_id
    `);
    expect(kept.rows).toEqual([
      { destination: "Lake", stay: "Cabin", friend: "Bee" },
    ]);

    // The new tables work, and cascade.
    await client.exec(`
      insert into option_votes (trip_id, user_id, option_id)
        values (7, 'u2', 3);
      insert into messages (trip_id, author_id, body)
        values (7, 'u2', 'Hello');
      update trips set winner_option_id = 3, voting_closed_at = now();
    `);
    await expect(
      client.exec(
        "insert into option_votes (trip_id, user_id, option_id) values (7, 'u2', 3)",
      ),
    ).rejects.toThrow();
    await client.exec("delete from trip_options where id = 3");
    expect(
      (await client.query("select winner_option_id from trips")).rows,
    ).toEqual([{ winner_option_id: null }]);
    expect((await client.query("select * from option_votes")).rows).toEqual([]);
    await client.exec(`delete from "user" where id = 'u2'`);
    expect(
      (await client.query("select author_id, body from messages")).rows,
    ).toEqual([{ author_id: null, body: "Hello" }]);
  } finally {
    await client.close();
  }
}, 30_000);
