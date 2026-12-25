import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

test.use({ viewport: { width: 360, height: 740 } });

async function newInviteLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = page.getByTestId("new-invite-link");
  await expect(link).toContainText("/join/");
  return (await link.innerText()).trim();
}

test("the trip page leads with the header, options, votes and messages", async ({
  browser,
}) => {
  // Two browsers and many steps.
  test.slow();
  const organizer = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();

  await signIn(organizer, newEmail());
  await createGroup(organizer, "Header trip", "Olive");
  await organizer.waitForLoadState("networkidle");

  // A saved budget must never show on the page.
  await organizer.getByLabel("Max budget").fill("7531");
  await organizer.getByLabel("Range 1 start").fill("2027-06-20");
  await organizer.getByLabel("Range 1 end").fill("2027-06-25");
  await organizer.getByRole("button", { name: "Save my details" }).click();
  await expect(organizer.getByTestId("details-saved")).toBeVisible();

  await expect(
    organizer.getByRole("heading", { name: "Header trip" }),
  ).toBeVisible();
  await expect(organizer.getByTestId("trip-dates")).not.toHaveText("");
  await expect(organizer.getByTestId("trip-members")).toContainText("Olive");
  expect(await organizer.locator("body").innerText()).not.toContain("7531");

  // Order: header, options, voting, messages, then details.
  const y = async (name: string) =>
    (await organizer.getByRole("heading", { name }).first().boundingBox())?.y ??
    Number.NaN;
  const votes = await y("Vote on a destination");
  const details = await y("Your details");
  expect(await y("Header trip")).toBeLessThan(votes);
  expect(votes).toBeLessThan(details);
  expect(
    (
      await organizer
        .getByRole("region", { name: "Message board" })
        .boundingBox()
    )?.y ?? Number.NaN,
  ).toBeLessThan(details);

  // Nothing scrolls sideways and the vote button is easy to tap.
  expect(
    await organizer.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  const vote = organizer.getByRole("button", { name: /^Vote for / }).first();
  expect((await vote.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

  // A friend signs in through the link and lands on the page. Opening the
  // link again goes straight there, without the join step.
  const link = await newInviteLink(organizer);
  await friend.goto(link);
  await expect(friend).toHaveURL(/\/sign-in\?next=%2Fjoin%2F/);
  await signIn(friend, newEmail(), "here");
  await expect(friend).toHaveURL(/\/join\//);
  await friend.getByLabel("Your display name").fill("Bee");
  await friend.getByRole("button", { name: "Join group" }).click();
  await expect(friend).toHaveURL(/\/groups\/[0-9a-f-]+$/);
  await expect(friend.getByTestId("trip-members")).toContainText("Bee");
  expect(await friend.locator("body").innerText()).not.toContain("7531");

  await friend.goto(link);
  await expect(friend).toHaveURL(/\/groups\/[0-9a-f-]+$/);
  await expect(
    friend.getByRole("heading", { name: "Header trip" }),
  ).toBeVisible();
});
