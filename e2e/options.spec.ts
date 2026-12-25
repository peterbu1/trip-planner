import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

// Each test signs in as a new user and creates a new group, so it starts with
// the sample option and nothing else.
test.beforeEach(async ({ page }) => {
  await signIn(page, newEmail());
  await createGroup(page);
  await page.waitForLoadState("networkidle");
});

const optionRegion = (page: Page, name: string) =>
  page.getByRole("region", { name: `Option ${name}` });

async function addOption(
  page: Page,
  destination: string,
  start: string,
  end: string,
) {
  const form = page.getByRole("region", { name: "Suggest a destination" });
  await form.getByLabel("Destination").fill(destination);
  await form.getByLabel("Start date").fill(start);
  await form.getByLabel("End date").fill(end);
  await form.getByRole("button", { name: "Add option" }).click();
  await expect(optionRegion(page, destination)).toBeVisible();
}

test("adds an option, an estimate, then the real listing", async ({ page }) => {
  // Details first, so the option has someone to plan for.
  await page.getByLabel("Max budget").fill("5000");
  await page.getByLabel("Range 1 start").fill("2027-06-01");
  await page.getByLabel("Range 1 end").fill("2027-06-30");
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(page.getByTestId("details-saved")).toBeVisible();

  const form = page.getByRole("region", { name: "Suggest a destination" });
  await form.getByLabel("Destination").fill("Lisbon");
  await form.getByLabel("Start date").fill("2027-06-20");
  await form.getByLabel("End date").fill("2027-06-22");
  await form.getByLabel("Styles").fill("beach, food");
  await form.getByRole("button", { name: "Add option" }).click();
  const lisbon = optionRegion(page, "Lisbon");
  await expect(lisbon).toContainText("2027-06-20 to 2027-06-22");
  await expect(lisbon).toContainText("beach, food");
  await expect(lisbon).toContainText("Suggested by Organizer Olive");

  // An estimate: a price range, and beds and amenities left unknown.
  await lisbon.getByRole("button", { name: "Add a stay", exact: true }).click();
  await lisbon.getByLabel("Stay name").fill("Beach house");
  await lisbon.getByLabel("Low price").fill("500");
  await lisbon.getByLabel("High price").fill("900");
  await lisbon.getByRole("button", { name: "Add stay", exact: true }).click();
  const stays = lisbon.getByRole("list", { name: "Stays for Lisbon" });
  await expect(stays).toContainText("Beach house");
  await expect(stays).toContainText("Estimate $500 to $900");
  await expect(stays).toContainText("beds unconfirmed");
  await expect(stays).toContainText("amenities unconfirmed");
  await expect(stays.getByText("Estimate", { exact: true })).toHaveCount(1);

  // The plan says it is an estimate and what is unconfirmed.
  const plans = lisbon.getByRole("list", { name: "Plans for Lisbon" });
  await expect(plans).toContainText("Beach house");
  await expect(plans).toContainText("Estimate: $500 to $900 each");
  await expect(plans).toContainText("Unconfirmed: beds, amenities");

  // Reloading shows what was saved.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(optionRegion(page, "Lisbon")).toContainText(
    "Estimate $500 to $900",
  );

  // A listing needs a real link.
  const row = stays.locator("> li");
  await lisbon
    .getByRole("button", { name: "Add listing to Beach house" })
    .click();
  await row.getByLabel("Stay name").fill("Sea Villa");
  await row.getByLabel("Total price").fill("700");
  await row.getByLabel("Listing link").fill("javascript:alert(1)");
  await row.getByLabel("Beds").fill("6");
  await row.getByRole("button", { name: "Save listing" }).click();
  await expect(row.getByRole("alert")).toHaveText(
    "Enter a link that starts with http:// or https://.",
  );
  await expect(stays).toContainText("Estimate $500 to $900");

  // The same stay becomes real: one stay, no estimate label, a safe link.
  await row.getByLabel("Listing link").fill("https://example.test/villa");
  await row.getByRole("button", { name: "Save listing" }).click();
  await expect(stays).toContainText("Sea Villa: $700, 6 beds");
  await expect(stays.locator("> li")).toHaveCount(1);
  await expect(stays.getByText("Estimate", { exact: true })).toHaveCount(0);
  const link = stays.getByRole("link", { name: "Open listing" });
  await expect(link).toHaveAttribute("href", "https://example.test/villa");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(plans).toContainText("Sea Villa");
  await expect(plans).toContainText("$700 each");
  await expect(plans).not.toContainText("Estimate:");
});

const counted =
  "Travel counted: each person's own city, or else the group's default city";
const partly =
  "Travel may not be counted: the group's default city has no estimate";

test("travel estimates are labelled, and travel not included is said", async ({
  page,
}) => {
  await addOption(page, "Lisbon", "2027-06-20", "2027-06-22");
  const lisbon = optionRegion(page, "Lisbon");
  const note = lisbon.getByTestId("travel-note");
  await expect(note).toHaveText("Travel not included");

  const add = async (city: string, mode: string, low: string, high: string) => {
    await lisbon.getByLabel("Travel from city").fill(city);
    await lisbon.getByLabel("Travel mode").selectOption(mode);
    await lisbon.getByLabel("Fare, low end").fill(low);
    await lisbon.getByLabel("Fare, high end").fill(high);
    await lisbon.getByRole("button", { name: "Add travel estimate" }).click();
  };
  const travel = lisbon.getByRole("list", { name: "Travel estimate list" });
  await add("Boston", "fly", "100", "300");
  await expect(travel).toContainText("Boston: flying, $100 to $300 each");
  await expect(travel.getByText("Estimate", { exact: true })).toHaveCount(1);
  // No estimate for the group's default city yet, so the label warns.
  await expect(note).toHaveText(partly);

  // One estimate per city, ignoring case.
  await add("  BOSTON ", "drive", "10", "20");
  await expect(lisbon.getByRole("alert").first()).toHaveText(
    "That city already has a travel estimate. Edit it instead.",
  );

  await add("philadelphia", "drive", "30", "80");
  await expect(travel).toContainText("philadelphia: driving, $30 to $80 each");
  await expect(note).toHaveText(counted);

  await page.getByRole("button", { name: "Remove travel from Boston" }).click();
  await expect(travel).not.toContainText("Boston");
});

test("deleting an option asks first and removes everything under it", async ({
  page,
}) => {
  await addOption(page, "Lisbon", "2027-06-20", "2027-06-22");
  const lisbon = optionRegion(page, "Lisbon");
  await lisbon.getByLabel("Cost item").fill("Boat tour");
  await lisbon.getByLabel("Amount").fill("120");
  await lisbon.getByRole("button", { name: "Add cost" }).click();
  await expect(
    lisbon.getByRole("list", { name: "Trip cost list" }),
  ).toContainText("Boat tour");

  await lisbon.getByRole("button", { name: "Delete option Lisbon" }).click();
  await expect(lisbon).toContainText("and all its stays, costs and travel");
  await lisbon.getByRole("button", { name: "Keep it" }).click();
  await expect(lisbon).toContainText("Boat tour");

  await lisbon.getByRole("button", { name: "Delete option Lisbon" }).click();
  await lisbon.getByRole("button", { name: "Confirm delete Lisbon" }).click();
  await expect(optionRegion(page, "Lisbon")).toHaveCount(0);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(optionRegion(page, "Lake country")).toBeVisible();
  await expect(optionRegion(page, "Lisbon")).toHaveCount(0);
});

test("edits an option's dates", async ({ page }) => {
  await addOption(page, "Lisbon", "2027-06-20", "2027-06-22");
  const lisbon = optionRegion(page, "Lisbon");
  await lisbon.getByRole("button", { name: "Edit option Lisbon" }).click();
  await lisbon.getByLabel("End date").fill("2027-06-25");
  await lisbon.getByRole("button", { name: "Save option" }).click();
  await expect(lisbon).toContainText("2027-06-20 to 2027-06-25");

  await lisbon.getByRole("button", { name: "Edit option Lisbon" }).click();
  await lisbon.getByLabel("End date").fill("2027-06-01");
  await lisbon.getByRole("button", { name: "Save option" }).click();
  await expect(lisbon.getByRole("alert")).toHaveText(
    "The end date cannot be before the start date.",
  );
});

test("members add options, and edit rights follow who added what", async ({
  browser,
}) => {
  const organizer = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();
  await signIn(organizer, newEmail());
  const path = await createGroup(organizer, "Cabin weekend", "Olive");
  await organizer.getByRole("button", { name: "Create invite link" }).click();
  const invite = organizer.getByTestId("new-invite-link");
  await expect(invite).toContainText("/join/");
  const link = (await invite.innerText()).trim();

  await friend.goto(link);
  await expect(friend).toHaveURL(/\/sign-in\?next=%2Fjoin%2F/);
  await signIn(friend, newEmail(), "here");
  await friend.getByLabel("Your display name").fill("Bee");
  await friend.getByRole("button", { name: "Join group" }).click();
  await expect(friend).toHaveURL(new RegExp(`${path}$`));
  await friend.waitForLoadState("networkidle");

  // Bee suggests a destination, and it shows who did.
  await addOption(friend, "Porto", "2027-07-01", "2027-07-03");
  await expect(optionRegion(friend, "Porto")).toContainText("Suggested by Bee");
  await expect(
    friend.getByRole("button", { name: "Delete option Porto" }),
  ).toBeVisible();

  // Bee cannot change the organizer's option, but can add a stay to it.
  const sample = optionRegion(friend, "Lake country");
  await expect(
    friend.getByRole("button", { name: "Edit option Lake country" }),
  ).toHaveCount(0);
  await expect(
    friend.getByRole("button", { name: "Delete option Lake country" }),
  ).toHaveCount(0);
  await expect(
    friend.getByRole("button", { name: "Remove stay Lake House" }),
  ).toHaveCount(0);
  await sample.getByRole("button", { name: "Add a stay", exact: true }).click();
  await sample.getByLabel("Stay name").fill("Bee's guess");
  await sample.getByLabel("Low price").fill("1000");
  await sample.getByLabel("High price").fill("1500");
  await sample.getByRole("button", { name: "Add stay", exact: true }).click();
  await expect(
    sample.getByRole("list", { name: "Stays for Lake country" }),
  ).toContainText("Bee's guess");
  await expect(
    friend.getByRole("button", { name: "Remove stay Bee's guess" }),
  ).toBeVisible();

  // The organizer sees both, and can change both.
  await organizer.reload();
  await organizer.waitForLoadState("networkidle");
  await expect(optionRegion(organizer, "Porto")).toContainText(
    "Suggested by Bee",
  );
  await expect(
    organizer.getByRole("button", { name: "Edit option Porto" }),
  ).toBeVisible();
  await expect(
    organizer.getByRole("button", { name: "Remove stay Bee's guess" }),
  ).toBeVisible();
  await expect(
    organizer.getByRole("button", { name: "Remove stay Lake House" }),
  ).toBeVisible();

  // The organizer deletes Bee's option after confirming.
  const porto = optionRegion(organizer, "Porto");
  await porto.getByRole("button", { name: "Delete option Porto" }).click();
  await porto.getByRole("button", { name: "Confirm delete Porto" }).click();
  await expect(optionRegion(organizer, "Porto")).toHaveCount(0);
  await friend.reload();
  await friend.waitForLoadState("networkidle");
  await expect(optionRegion(friend, "Porto")).toHaveCount(0);
});
