import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export function newEmail(): string {
  return `friend-${randomUUID()}@example.test`;
}

// Signs in by emailed link. The dev server keeps the last link for the address
// and serves it only because the test server sets EXPOSE_DEV_LINKS=1.
// Pass the page you are already on (the sign-in page, perhaps with a return
// path) as `from`, or leave it out to open /sign-in.
export async function signIn(
  page: Page,
  email: string,
  from?: string,
): Promise<void> {
  if (from === undefined) await page.goto("/sign-in");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  // By text: the dev server's "Compiling..." badge also has the status role.
  await expect(page.getByText("Check your email")).toBeVisible();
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

// Creates a group from the home page and opens it. Returns the group's path.
export async function createGroup(
  page: Page,
  name = "Lake trip",
  displayName = "Organizer Olive",
): Promise<string> {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Group name").fill(name);
  const display = page.getByLabel("Your display name");
  if (await display.isVisible()) await display.fill(displayName);
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page).toHaveURL(/\/groups\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  return new URL(page.url()).pathname;
}
