import { expect, test } from "@playwright/test";
import { newEmail, signIn } from "./auth.ts";

// The group is stored in the database, so every test starts from an empty one:
// each signs in as a new user.
test.beforeEach(async ({ page }) => {
  await signIn(page, newEmail());
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Clear group" }).click();
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(0);
});

test("a friend is still there after a reload", async ({ page }) => {
  await page.getByLabel("Name").fill("Robin");
  await page.getByLabel("Max budget").fill("987654");
  await page.getByLabel("Weekend: June 12").check();
  await page.getByRole("button", { name: "Add friend" }).click();
  const friends = page.getByRole("list", { name: "Friends" });
  await expect(friends).toContainText("Robin");
  await page.reload();
  await expect(friends).toContainText("Robin");
  await expect(page.locator("body")).not.toContainText("987654");
});

test("adds a friend and never shows the budget", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Name").fill("Robin");
  await page.getByLabel("Max budget").fill("987654");
  await page.getByLabel("Weekend: June 12").check();
  await page.getByRole("button", { name: "Add friend" }).click();
  await expect(page.getByRole("list", { name: "Friends" })).toContainText(
    "Robin",
  );
  await expect(page.locator("body")).not.toContainText("987654");
  await expect(page.getByLabel("Max budget")).toHaveValue("");
});

test("invalid input shows an error and adds nobody", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const add = page.getByRole("button", { name: "Add friend" });
  const alert = page.locator("form [role=alert]");
  const friends = page.getByRole("list", { name: "Friends" }).locator("> li");
  await page.getByLabel("Weekend: June 12").check();
  await page.getByLabel("Max budget").fill("100");
  await add.click();
  await expect(alert).toHaveText("Enter a name.");

  await page.getByLabel("Name").fill("Robin");
  await page.getByLabel("Max budget").fill("0");
  await add.click();
  await expect(alert).toHaveText("Enter a budget greater than zero.");

  await page.getByLabel("Max budget").fill("100");
  await page.getByLabel("Weekend: June 12").uncheck();
  await add.click();
  await expect(alert).toHaveText("Pick at least one weekend.");

  await expect(friends).toHaveCount(0);
});

test("loads the sample group, shows plans, and clears", async ({ page }) => {
  await page.goto("/");
  const friends = page.getByRole("list", { name: "Friends" }).locator("> li");
  await page.getByRole("button", { name: "Load sample group" }).click();
  await expect(friends).toHaveCount(12);
  const plans = page.getByRole("list", { name: "Plans" }).locator("> li");
  await expect(plans.first()).toContainText("each");
  await expect(plans.first()).toContainText("goes without");
  expect(await plans.count()).toBeLessThanOrEqual(3);
  await page.getByRole("button", { name: "Clear group" }).click();
  await expect(friends).toHaveCount(0);
});

test("explains when no plan works", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Name").fill("Robin");
  await page.getByLabel("Max budget").fill("1");
  await page.getByLabel("Weekend: June 12").check();
  await page.getByRole("button", { name: "Add friend" }).click();
  await expect(page.getByLabel("No plan")).toContainText(
    "No plan works for everyone",
  );
  await expect(page.getByLabel("No plan")).toContainText("(price)");
});
