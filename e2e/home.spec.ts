import { expect, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

test("a signed-out visitor is sent to sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings$/);
  // Google is not configured here, so only the emailed link is offered.
  await expect(page.getByText("Continue with Google")).toHaveCount(0);
});

test("the home page loads after sign-in, and sign-out returns to sign-in", async ({
  page,
}) => {
  await signIn(page, newEmail());
  await expect(
    page.getByRole("heading", { name: "Trip Planner" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("the test-link route has nothing for an unknown address", async ({
  request,
}) => {
  const response = await request.get("/api/dev/last-link?email=nobody@x.test");
  expect(response.status()).toBe(404);
});

test("two users each see only their own group", async ({ browser }) => {
  const one = await (await browser.newContext()).newPage();
  const two = await (await browser.newContext()).newPage();
  await signIn(one, newEmail());
  await signIn(two, newEmail());
  await createGroup(one);
  const twoPath = await createGroup(two);
  await one.getByRole("button", { name: "Load sample group" }).click();
  await expect(
    one.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(12);
  await two.goto(twoPath);
  await expect(
    two.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(0);
  await one.context().close();
  await two.context().close();
});

test("deleting the account removes the data", async ({ page }) => {
  const email = newEmail();
  await signIn(page, email);
  await createGroup(page);
  await page.getByRole("button", { name: "Load sample group" }).click();
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li"),
  ).toHaveCount(12);
  await page.getByRole("link", { name: email }).click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await page.getByRole("button", { name: "Yes, delete everything" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  await signIn(page, email);
  await expect(page.getByRole("list", { name: "Your groups" })).toHaveCount(0);
});
