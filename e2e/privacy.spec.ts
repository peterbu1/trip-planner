import { expect, test } from "@playwright/test";
import { newEmail, signIn } from "./auth";

test("the privacy notice is public and says how to delete data", async ({
  page,
}) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(page.getByText("Delete account").first()).toBeVisible();
  await expect(page.getByText("contact the person who invited")).toBeVisible();
});

test("the sign-in page and settings link to it", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "privacy notice" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await signIn(page, newEmail());
  await page.goto("/settings");
  await page.getByRole("link", { name: "Privacy notice" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
});
