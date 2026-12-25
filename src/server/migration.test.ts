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
      join trip_options x on x.trip_id = t.id
      join stays s on s.option_id = x.id
      join cost_items c on c.option_id = x.id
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

it("turns each existing trip into one option, keeping stays, costs and opt-ins", async () => {
  const client = new PGlite("memory://");
  try {
    await run(client, 0, 5);
    await client.exec(`
      insert into "user" (id, name, email) values
        ('u1', 'Olive', 'olive@example.test'),
        ('u2', 'Bee', 'bee@example.test');
      insert into groups (id, name, organizer_id) values
        ('g1', 'Lake', 'u1'), ('g2', 'Hills', 'u2'),
        ('g3', 'Empty', 'u2'), ('g4', 'Mixed', 'u2');
      insert into trips (id, group_id, name, destination, styles) values
        (1, 'g1', 'Lake week', 'Lake', '{beach,food}'),
        (2, 'g2', 'Hill week', 'Hills', '{}'),
        (3, 'g3', 'Nothing yet', 'Nowhere', '{}'),
        (4, 'g4', 'Mixed week', 'Mix', '{}');
      insert into friends (id, trip_id, name, added_by, max_budget,
          available_weekends, must_haves, nice_to_haves, date_ranges)
        values (1, 1, 'Robin', 'u1', 500, '{June 12}', '{}', '{}',
                '{2027-06-12/2027-06-12}'),
               (2, 1, 'Sam', null, 500, '{June 14}', '{}', '{}',
                '{2027-06-14/2027-06-14}'),
               (3, 1, 'Kit', null, 500, '{June 14}', '{}', '{}',
                '{2027-06-14/2027-06-14}');
      insert into cost_items (id, trip_id, name, category, amount,
          per_person, optional) values
        (1, 1, 'Ski pass', 'activity', 80, true, true),
        (2, 2, 'Fuel', 'travel', 40, false, false);
      insert into friend_cost_opt_ins (friend_id, cost_item_id) values (1, 1);
    `);
    // Stay names are data: quotes, semicolons and odd weekends must survive.
    const odd = `O'Brien's "Cabin"; drop table stays; --`;
    const add = (
      trip: number,
      name: string,
      weekend: string,
      date: string | null,
    ) =>
      client.query(
        `insert into stays (trip_id, name, weekend, date, total_price, beds, amenities)
         values ($1, $2, $3, $4, 900, 6, '{parking}')`,
        [trip, name, weekend, date],
      );
    await add(1, odd, "June 12", "2027-06-12");
    await add(1, "Lodge", "June 14", "2027-06-14");
    await add(2, "Odd", "Midsummer", null);
    await add(2, "Dated", "June 12", "2027-06-12");
    await add(4, "Same", "June 12", "2027-06-12");
    await add(4, "Same again", "June 12", "2027-06-12");

    await run(client, 6, 9999);

    const options = await client.query(`
      select t.id as trip, o.destination, o.start_date, o.end_date, o.styles,
             o.created_by
      from trip_options o join trips t on t.id = o.trip_id order by t.id
    `);
    const base = { styles: [] as string[] };
    expect(options.rows).toEqual([
      // Every stay has a date: one day, the one most friends are free on. A
      // span from first to last would leave nobody free for all of it.
      {
        trip: 1,
        destination: "Lake",
        start_date: "2027-06-14",
        end_date: "2027-06-14",
        styles: ["beach", "food"],
        created_by: "u1",
      },
      // One stay has no date, so the dates cannot be derived. Left empty.
      {
        ...base,
        trip: 2,
        destination: "Hills",
        start_date: null,
        end_date: null,
        created_by: "u2",
      },
      // A trip with no stays still becomes an option.
      {
        ...base,
        trip: 3,
        destination: "Nowhere",
        start_date: null,
        end_date: null,
        created_by: "u2",
      },
      {
        ...base,
        trip: 4,
        destination: "Mix",
        start_date: "2027-06-12",
        end_date: "2027-06-12",
        created_by: "u2",
      },
    ]);

    const stays = await client.query<{
      trip: number;
      name: string;
      weekend: string;
      date: string | null;
    }>(`
      select s.name, s.weekend, s.date, s.kind, s.total_price, s.beds,
             s.amenities, s.link, s.price_low, t.id as trip
      from stays s join trip_options o on o.id = s.option_id
      join trips t on t.id = o.trip_id order by s.id
    `);
    expect(stays.rows.map((r) => [r.trip, r.name, r.weekend, r.date])).toEqual([
      [1, odd, "June 12", "2027-06-12"],
      [1, "Lodge", "June 14", "2027-06-14"],
      [2, "Odd", "Midsummer", null],
      [2, "Dated", "June 12", "2027-06-12"],
      [4, "Same", "June 12", "2027-06-12"],
      [4, "Same again", "June 12", "2027-06-12"],
    ]);
    // Existing stays are real listings with their beds and amenities intact.
    expect(stays.rows[0]).toMatchObject({
      kind: "listing",
      total_price: 900,
      beds: 6,
      amenities: ["parking"],
      link: null,
      price_low: null,
    });

    const costs = await client.query(`
      select c.id, c.name, t.id as trip, c.created_by
      from cost_items c join trip_options o on o.id = c.option_id
      join trips t on t.id = o.trip_id order by c.id
    `);
    expect(costs.rows).toEqual([
      { id: 1, name: "Ski pass", trip: 1, created_by: null },
      { id: 2, name: "Fuel", trip: 2, created_by: null },
    ]);
    // The opt-in still points at the same cost item.
    const optIns = await client.query(
      "select friend_id, cost_item_id from friend_cost_opt_ins",
    );
    expect(optIns.rows).toEqual([{ friend_id: 1, cost_item_id: 1 }]);
    const friends = await client.query("select name, max_budget from friends");
    expect(friends.rows).toEqual(
      ["Robin", "Sam", "Kit"].map((name) => ({ name, max_budget: 500 })),
    );

    // The old trip columns are gone, and the new table works.
    await expect(client.query("select trip_id from stays")).rejects.toThrow();
    await client.exec(`
      insert into travel_estimates (option_id, city, city_key, mode, low, high)
      values (1, 'Boston', 'boston', 'drive', 20, 60)
    `);
    await expect(
      client.exec(`
        insert into travel_estimates (option_id, city, city_key, mode, low, high)
        values (1, 'BOSTON', 'boston', 'fly', 50, 90)
      `),
    ).rejects.toThrow();
  } finally {
    await client.close();
  }
}, 30_000);
