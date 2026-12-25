import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

let groupPath = "";

// The group is stored in the database, so every test starts from an empty one:
// each signs in as a new user and creates a new group.
test.beforeEach(async ({ page }) => {
  await signIn(page, newEmail());
  groupPath = await createGroup(page);
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(0);
});

async function freeJune12(page: Page, budget: string) {
  await page.getByLabel("Max budget").fill(budget);
  await page.getByLabel("Range 1 start").fill("2027-06-10");
  await page.getByLabel("Range 1 end").fill("2027-06-14");
}

const saved = (page: Page) => page.getByTestId("details-saved");

test("my details are still there after a reload, and never shown to others", async ({
  page,
}) => {
  await freeJune12(page, "987654");
  await page.getByLabel("My starting city").fill("Lisbon");
  await page.getByLabel("Interest: beach").check();
  await page.getByLabel("Other interests").fill("birdwatching");
  await page.getByLabel("Places I rule out").fill("Atlantis");
  await page.getByRole("button", { name: "Save my details" }).click();
  // Wait for the save to show before reloading, which would cut it off.
  await expect(saved(page)).toBeVisible();
  const friends = page.getByRole("list", { name: "Friends" });
  await expect(friends).toContainText("Organizer Olive");

  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("Max budget")).toHaveValue("987654");
  await expect(page.getByLabel("Range 1 start")).toHaveValue("2027-06-10");
  await expect(page.getByLabel("Range 1 end")).toHaveValue("2027-06-14");
  await expect(page.getByLabel("My starting city")).toHaveValue("Lisbon");
  await expect(page.getByLabel("Interest: beach")).toBeChecked();
  await expect(page.getByLabel("Other interests")).toHaveValue("birdwatching");
  await expect(page.getByLabel("Places I rule out")).toHaveValue("Atlantis");
  // The members list says filled in, and nothing else.
  await expect(page.getByRole("list", { name: "Members" })).toContainText(
    "Details filled in",
  );
  await expect(page.locator("main")).not.toContainText("Lisbon");
  await expect(page.locator("main")).not.toContainText("Atlantis");
});

test("I can edit my own details", async ({ page }) => {
  await freeJune12(page, "5000");
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(saved(page)).toBeVisible();
  const plans = page.getByRole("list", { name: "Plans" }).locator("> li");
  await expect(plans.first()).toContainText("each");

  // Dates that miss every stay leave no plan.
  await page.getByLabel("Range 1 start").fill("2027-07-01");
  await page.getByLabel("Range 1 end").fill("2027-07-03");
  await expect(saved(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(saved(page)).toBeVisible();
  await expect(page.getByLabel("No plan")).toContainText("(dates)");
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(1);
});

test("invalid input shows an error and saves nothing", async ({ page }) => {
  const save = page.getByRole("button", { name: "Save my details" });
  const alert = page.locator("form [role=alert]");
  const friends = page.getByRole("list", { name: "Friends" }).locator("> li");
  await page.getByLabel("Range 1 start").fill("2027-06-10");
  await page.getByLabel("Range 1 end").fill("2027-06-14");
  await save.click();
  await expect(alert).toHaveText("Enter a budget greater than zero.");

  await page.getByLabel("Max budget").fill("0");
  await save.click();
  await expect(alert).toHaveText("Enter a budget greater than zero.");

  await page.getByLabel("Max budget").fill("100");
  await page.getByLabel("Range 1 start").fill("2027-06-14");
  await page.getByLabel("Range 1 end").fill("2027-06-10");
  await save.click();
  await expect(alert).toHaveText("A date range cannot end before it starts.");

  await page.getByRole("button", { name: "Remove range 1" }).click();
  await save.click();
  await expect(alert).toHaveText("Add at least one date range.");

  await expect(friends).toHaveCount(0);
});

test("loads the sample group, shows plans, and clears", async ({ page }) => {
  await page.goto(groupPath);
  const friends = page.getByRole("list", { name: "Friends" }).locator("> li");
  await page.getByRole("button", { name: "Load sample group" }).click();
  await expect(friends).toHaveCount(12);
  const plans = page.getByRole("list", { name: "Plans" }).locator("> li");
  await expect(plans.first()).toContainText("each");
  // Every sample stay takes the option's dates, so the cheapest stay with every
  // amenity leads, and a later plan shows who would go without.
  await expect(plans.first()).toContainText("Creek Cottage");
  await expect(plans.first()).not.toContainText("goes without");
  await expect(plans.filter({ hasText: "goes without" }).first()).toBeVisible();
  expect(await plans.count()).toBeLessThanOrEqual(3);
  await page.getByRole("button", { name: "Clear group" }).click();
  await expect(friends).toHaveCount(0);
});

test("the organizer can delete an entry not tied to a member", async ({
  page,
}) => {
  await page.goto(groupPath);
  await page.getByRole("button", { name: "Load sample group" }).click();
  const unlinked = page
    .getByRole("list", { name: "Unlinked entries" })
    .locator("> li");
  await expect(unlinked).toHaveCount(12);
  await expect(unlinked.first()).toContainText("(not a member)");
  await page.getByRole("button", { name: "Delete entry Alex" }).click();
  await expect(unlinked).toHaveCount(11);
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(11);
});

test("the organizer sets the group's default city", async ({ page }) => {
  await expect(page.getByTestId("default-city")).toHaveText("Philadelphia");
  await page.getByLabel("Default city for the group").fill("Boston");
  await page.getByRole("button", { name: "Save default city" }).click();
  await expect(page.getByTestId("city-message")).toHaveText(
    "Default city saved.",
  );
  await page.reload();
  await expect(page.getByTestId("default-city")).toHaveText("Boston");
  await expect(page.getByLabel("My starting city")).toHaveAttribute(
    "placeholder",
    "Boston",
  );
});

test("explains when no plan works", async ({ page }) => {
  await page.goto(groupPath);
  await freeJune12(page, "1");
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(page.getByLabel("No plan")).toContainText(
    "No plan works for everyone",
  );
  await expect(page.getByLabel("No plan")).toContainText("(price)");
});

test("adds, edits and removes a cost item", async ({ page }) => {
  await page.goto(groupPath);
  await page.waitForLoadState("networkidle");
  const items = page.getByRole("list", { name: "Trip cost list" });
  await page.getByLabel("Cost item").fill("Firewood");
  await page.getByLabel("Amount").fill("80");
  await page.getByRole("button", { name: "Add cost" }).click();
  await expect(items).toContainText("Firewood");
  await expect(items).toContainText("$80");

  await page.getByRole("button", { name: "Edit Firewood" }).click();
  await page.getByLabel("Amount").fill("95");
  await page.getByRole("button", { name: "Save cost" }).click();
  await expect(items).toContainText("$95");
  await expect(items).not.toContainText("$80");

  await page.getByRole("button", { name: "Remove Firewood" }).click();
  await expect(items).not.toContainText("Firewood");
});

test("a cost item with a bad amount shows an error", async ({ page }) => {
  await page.goto(groupPath);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Cost item").fill("Firewood");
  await page.getByLabel("Amount").fill("0");
  await page.getByRole("button", { name: "Add cost" }).click();
  await expect(page.locator("form [role=alert]")).toHaveText(
    "Enter an amount greater than zero.",
  );
});

test("opting into an optional extra counts toward my budget", async ({
  page,
}) => {
  await page.goto(groupPath);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Cost item").fill("Spa day");
  await page.getByLabel("Amount").fill("9999");
  await page.getByLabel("Paid by each person").check();
  await page.getByLabel("Optional", { exact: true }).check();
  await page.getByRole("button", { name: "Add cost" }).click();
  await expect(page.getByLabel("Opt in: Spa day")).toBeVisible();

  // Not opted in: the spa does not rule anything out.
  await freeJune12(page, "5000");
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(saved(page)).toBeVisible();
  const plans = page.getByRole("list", { name: "Plans" }).locator("> li");
  await expect(plans.first()).toContainText("each");

  // Opted in: the same budget no longer covers the trip.
  await page.getByLabel("Opt in: Spa day").check();
  await page.getByRole("button", { name: "Save my details" }).click();
  await expect(saved(page)).toBeVisible();
  await expect(page.getByLabel("No plan")).toContainText("(price)");
  await expect(page.locator("main")).not.toContainText("5000");
});
