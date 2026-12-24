import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export function newEmail(): string {
  return `friend-${randomUUID()}@example.test`;
}

// Signs in by emailed link. The dev server keeps the last link for the address
// and serves it only because the test server sets EXPOSE_DEV_LINKS=1.
export async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  let link = "";
  await expect
    .poll(async () => {
      const response = await page.request.get(
        `/api/dev/last-link?email=${encodeURIComponent(email)}`,
      );
      if (!response.ok()) return "";
      link = (await response.json()).link;
      return link;
    })
    .not.toBe("");
  await page.goto(link);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
}
