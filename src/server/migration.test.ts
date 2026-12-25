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

it("adds your details to a populated database without losing data", async () => {
  const client = new PGlite("memory://");
  try {
    await run(client, 0, 4);
    await client.exec(`
      insert into "user" (id, name, email) values
        ('u1', 'Olive', 'olive@example.test'),
        ('u2', 'Bee', 'bee@example.test');
      insert into groups (id, name, organizer_id) values ('g1', 'Lake', 'u1');
      insert into trips (id, group_id, name, destination)
        values (7, 'g1', 'Lake week', 'Lake');
      insert into stays (trip_id, name, weekend, total_price, beds, amenities)
        values (7, 'Cabin', 'June 12', 900, 6, '{}'),
               (7, 'Lodge', 'June 19', 900, 6, '{}'),
               (7, 'Odd', 'Midsummer', 900, 6, '{}'),
               (7, 'Late', 'July 31', 900, 6, '{}'),
               (7, 'Never', 'February 30', 900, 6, '{}'),
               (7, 'Leap', 'February 29', 900, 6, '{}');
      insert into friends (id, trip_id, name, added_by, max_budget,
          available_weekends, must_haves, nice_to_haves) values
        (1, 7, 'Sample', null, 500, '{June 12,June 19}', '{parking}', '{}'),
        (2, 7, 'Bee', 'u2', 300, '{June 19}', '{}', '{hot tub}'),
        (3, 7, 'Bee again', 'u2', 200, '{June 12}', '{}', '{}'),
        (4, 7, 'Nowhere', 'u1', 100, '{Midsummer}', '{}', '{}');
    `);

    await run(client, 5, 9999);

    const { rows } = await client.query(`
      select id, name, added_by, max_budget, available_weekends,
             must_haves, date_ranges, interests, ruled_out_places,
             starting_city
      from friends order by id
    `);
    const none = { interests: [], ruled_out_places: [], starting_city: null };
    expect(rows).toEqual([
      {
        id: 1,
        name: "Sample",
        added_by: null,
        max_budget: 500,
        available_weekends: ["June 12", "June 19"],
        must_haves: ["parking"],
        date_ranges: ["2027-06-12/2027-06-12", "2027-06-19/2027-06-19"],
        ...none,
      },
      {
        id: 2,
        name: "Bee",
        added_by: "u2",
        max_budget: 300,
        available_weekends: ["June 19"],
        must_haves: [],
        date_ranges: ["2027-06-19/2027-06-19"],
        ...none,
      },
      // The second entry is kept, but no longer tied to the member.
      {
        id: 3,
        name: "Bee again",
        added_by: null,
        max_budget: 200,
        available_weekends: ["June 12"],
        must_haves: [],
        date_ranges: ["2027-06-12/2027-06-12"],
        ...none,
      },
      {
        id: 4,
        name: "Nowhere",
        added_by: "u1",
        max_budget: 100,
        available_weekends: ["Midsummer"],
        must_haves: [],
        date_ranges: [],
        ...none,
      },
    ]);

    const stays = await client.query(
      "select name, weekend, date from stays order by id",
    );
    expect(stays.rows).toEqual([
      { name: "Cabin", weekend: "June 12", date: "2027-06-12" },
      { name: "Lodge", weekend: "June 19", date: "2027-06-19" },
      { name: "Odd", weekend: "Midsummer", date: null },
      { name: "Late", weekend: "July 31", date: "2027-07-31" },
      // Not days in 2027, so they keep no date and do not stop the migration.
      { name: "Never", weekend: "February 30", date: null },
      { name: "Leap", weekend: "February 29", date: null },
    ]);

    const group = await client.query("select default_city from groups");
    expect(group.rows).toEqual([{ default_city: "Philadelphia" }]);

    // A member now has one entry per trip, but unlinked entries can be many.
    await expect(
      client.exec(`
        insert into friends (id, trip_id, name, added_by, max_budget,
            available_weekends, must_haves, nice_to_haves)
          values (100, 7, 'Dup', 'u2', 1, '{}', '{}', '{}')
      `),
    ).rejects.toThrow();
    await client.exec(`
      insert into friends (id, trip_id, name, max_budget, available_weekends,
          must_haves, nice_to_haves)
        values (101, 7, 'Another', 1, '{}', '{}', '{}'),
               (102, 7, 'And another', 1, '{}', '{}', '{}')
    `);
  } finally {
    await client.close();
  }
}, 30_000);
