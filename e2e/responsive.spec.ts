import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

test.use({ viewport: { width: 360, height: 740 } });

test.beforeEach(async ({ page }) => {
  await signIn(page, newEmail());
  await createGroup(page);
  await page.waitForLoadState("networkidle");
});

const fitsWidth = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

test("styles are applied and nothing overflows on a phone", async ({
  page,
}) => {
  const add = page.getByRole("button", { name: "Add friend" });
  await expect(add).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  expect(await fitsWidth(page)).toBe(true);
  await page.getByRole("button", { name: "Load sample group" }).click();
  await expect(
    page.getByRole("list", { name: "Friends" }).locator("> li").first(),
  ).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
});

test("buttons are easy to tap", async ({ page }) => {
  for (const name of ["Add friend", "Load sample group"]) {
    const box = await page.getByRole("button", { name }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test("keyboard use works", async ({ page }) => {
  await page.getByLabel("Name").focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Max budget")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox").first()).toBeFocused();
  await page.getByLabel("Name").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
});
