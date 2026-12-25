import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

async function newInviteLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = page.getByTestId("new-invite-link");
  await expect(link).toContainText("/join/");
  return (await link.innerText()).trim();
}

// Opens the link signed out, signs in on the page it leads to, and lands back
// on the link.
async function signInThroughLink(
  page: Page,
  link: string,
  email = newEmail(),
): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fjoin%2F/);
  await signIn(page, email, "here");
  await expect(page).toHaveURL(/\/join\//);
}

test("an organizer invites a friend, who joins through the link", async ({
  browser,
}) => {
  const organizer = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();
  const stranger = await (await browser.newContext()).newPage();

  await signIn(organizer, newEmail());
  const path = await createGroup(organizer, "Cabin weekend", "Olive");
  const link = await newInviteLink(organizer);
  await expect(
    organizer.getByRole("list", { name: "Invite links" }).locator("> li"),
  ).toHaveCount(1);

  const friendEmail = newEmail();
  await signInThroughLink(friend, link, friendEmail);
  await friend.getByLabel("Your display name").fill("Bee");
  await friend.getByRole("button", { name: "Join group" }).click();
  await expect(friend).toHaveURL(new RegExp(`${path}$`));
  await expect(
    friend.getByRole("heading", { name: "Cabin weekend" }),
  ).toBeVisible();
  const members = friend.getByRole("list", { name: "Members" });
  await expect(members).toContainText("Olive (organizer)");
  await expect(members).toContainText("Bee");
  await expect(friend.locator("main")).not.toContainText("@example.test");
  // A member is not the organizer.
  await expect(
    friend.getByRole("button", { name: "Create invite link" }),
  ).toHaveCount(0);
  await expect(
    friend.getByRole("button", { name: "Load sample group" }),
  ).toHaveCount(0);

  // A member can add a friend entry.
  await friend.waitForLoadState("networkidle");
  await friend.getByLabel("Name").fill("Robin");
  await friend.getByLabel("Max budget").fill("500");
  await friend.getByLabel("Weekend: June 12").check();
  await friend.getByRole("button", { name: "Add friend" }).click();
  await expect(friend.getByRole("list", { name: "Friends" })).toContainText(
    "Robin",
  );

  // Someone outside the group gets the same page as for a group that is not there.
  await signIn(stranger, newEmail());
  const real = await stranger.goto(path);
  expect(real?.status()).toBe(404);
  const missing = await stranger.goto("/groups/no-such-group");
  expect(missing?.status()).toBe(404);
  await stranger.goto("/");
  await expect(stranger.locator("main")).not.toContainText("Cabin weekend");

  // Removing the member cuts off access at once, and removes their entries.
  await organizer.reload();
  await organizer.getByRole("button", { name: "Remove member Bee" }).click();
  await expect(
    organizer.getByRole("list", { name: "Members" }),
  ).not.toContainText("Bee");
  await expect(
    organizer.getByRole("list", { name: "Friends" }),
  ).not.toContainText("Robin");
  const gone = await friend.goto(path);
  expect(gone?.status()).toBe(404);

  for (const p of [organizer, friend, stranger]) await p.context().close();
});

test("a revoked link no longer works", async ({ browser }) => {
  const organizer = await (await browser.newContext()).newPage();
  const late = await (await browser.newContext()).newPage();
  await signIn(organizer, newEmail());
  await createGroup(organizer, "Ski trip", "Olive");
  const link = await newInviteLink(organizer);
  await organizer.getByRole("button", { name: /^Revoke link/ }).click();
  await expect(
    organizer.getByRole("list", { name: "Invite links" }).locator("> li"),
  ).toHaveCount(0);

  await signInThroughLink(late, link);
  await late.getByLabel("Your display name").fill("Late");
  await late.getByRole("button", { name: "Join group" }).click();
  await expect(late.locator("form [role=alert]")).toHaveText(
    "This invite link is not valid.",
  );
  await expect(late).toHaveURL(/\/join\//);
  await late.goto("/");
  await expect(late.locator("main")).not.toContainText("Ski trip");
  for (const p of [organizer, late]) await p.context().close();
});

test("a full group refuses new members with a message", async ({ browser }) => {
  const organizer = await (await browser.newContext()).newPage();
  const late = await (await browser.newContext()).newPage();
  await signIn(organizer, newEmail());
  await createGroup(organizer, "Tiny trip", "Olive");
  const link = await newInviteLink(organizer);
  await organizer.waitForLoadState("networkidle");
  await organizer.getByLabel(/Most members/).fill("1");
  await organizer.getByRole("button", { name: "Save limit" }).click();
  // Wait for the save to show before reloading, which would cut it off.
  await expect(organizer.getByText("Limit: 1 members.")).toBeVisible();
  await organizer.reload();
  await expect(organizer.getByText("Limit: 1 members.")).toBeVisible();

  await signInThroughLink(late, link);
  await late.getByLabel("Your display name").fill("Late");
  await late.getByRole("button", { name: "Join group" }).click();
  await expect(late.locator("form [role=alert]")).toHaveText(
    "This group is full.",
  );

  // Clearing the limit shows it is gone.
  await organizer.getByLabel(/Most members/).fill("");
  await organizer.getByRole("button", { name: "Save limit" }).click();
  await expect(organizer.getByText(/^Limit:/)).toHaveCount(0);
  await organizer.reload();
  await expect(organizer.getByText(/^Limit:/)).toHaveCount(0);
  for (const p of [organizer, late]) await p.context().close();
});

test("the organizer is warned before deleting the account", async ({
  page,
}) => {
  await signIn(page, newEmail());
  await createGroup(page, "Doomed trip");
  await page.goto("/settings");
  await expect(
    page.getByRole("list", { name: "Groups that will be deleted" }),
  ).toContainText("Doomed trip");
});
