import { expect, type Page, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

async function newInviteLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create invite link" }).click();
  const link = page.getByTestId("new-invite-link");
  await expect(link).toContainText("/join/");
  return (await link.innerText()).trim();
}

async function joinThroughLink(
  page: Page,
  link: string,
  name: string,
): Promise<void> {
  await page.goto(link);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fjoin%2F/);
  await signIn(page, newEmail(), "here");
  await expect(page).toHaveURL(/\/join\//);
  await page.getByLabel("Your display name").fill(name);
  await page.getByRole("button", { name: "Join group" }).click();
  await expect(page).toHaveURL(/\/groups\/[0-9a-f-]+$/);
  await page.waitForLoadState("networkidle");
}

test("members vote, the organizer breaks a tie, and the board shows text", async ({
  browser,
}) => {
  const organizer = await (await browser.newContext()).newPage();
  const friend = await (await browser.newContext()).newPage();

  await signIn(organizer, newEmail());
  const path = await createGroup(organizer, "Vote trip", "Olive");
  await organizer.waitForLoadState("networkidle");

  // The trip starts with the sample option. Add a second one.
  const form = organizer.getByRole("region", { name: "Suggest a destination" });
  await form.getByLabel("Destination").fill("Lisbon");
  await form.getByLabel("Start date").fill("2027-06-20");
  await form.getByLabel("End date").fill("2027-06-22");
  await form.getByRole("button", { name: "Add option" }).click();
  await expect(
    organizer.getByRole("region", { name: "Option Lisbon" }),
  ).toBeVisible();

  await joinThroughLink(friend, await newInviteLink(organizer), "Bee");
  await expect(friend).toHaveURL(new RegExp(`${path}$`));

  // Each votes for a different option.
  const orgRow = organizer.getByTestId("vote-row-Lisbon");
  await organizer.getByRole("button", { name: "Vote for Lisbon" }).click();
  await expect(orgRow).toContainText("Your vote");
  await expect(organizer.getByTestId("votes-Lisbon")).toHaveText("1 vote");

  const beeRow = friend.getByTestId("vote-row-Lake country");
  await friend.getByRole("button", { name: "Vote for Lake country" }).click();
  await expect(beeRow).toContainText("Your vote");

  // A reload shows totals, not who voted. Bee has only their own vote.
  await friend.reload();
  await friend.waitForLoadState("networkidle");
  await expect(friend.getByTestId("votes-Lisbon")).toHaveText("1 vote");
  await expect(friend.getByTestId("votes-Lake country")).toHaveText("1 vote");
  await expect(friend.getByTestId("vote-row-Lisbon")).not.toContainText(
    "Your vote",
  );
  await expect(friend.getByTestId("vote-row-Lake country")).toContainText(
    "Your vote",
  );
  // A member cannot close voting.
  await expect(
    friend.getByRole("button", { name: "Close voting" }),
  ).toHaveCount(0);

  // The organizer closes with a tie and picks the winner.
  await organizer.getByRole("button", { name: "Close voting" }).click();
  const status = organizer.getByTestId("voting-status");
  await expect(status).toContainText("closed with a tie");
  // No options can be added or deleted now.
  await expect(
    organizer.getByRole("region", { name: "Suggest a destination" }),
  ).toHaveCount(0);
  await expect(
    organizer.getByRole("button", { name: "Delete option Lisbon" }),
  ).toHaveCount(0);
  await organizer
    .getByRole("button", { name: "Pick Lisbon as the winner" })
    .click();
  await expect(status).toContainText("The winner is Lisbon");

  await friend.reload();
  await friend.waitForLoadState("networkidle");
  await expect(friend.getByTestId("voting-status")).toContainText(
    "The winner is Lisbon",
  );
  await expect(
    friend.getByRole("button", { name: "Vote for Lisbon" }),
  ).toHaveCount(0);

  // Reopening clears the winner and keeps the votes.
  await organizer.getByRole("button", { name: "Reopen voting" }).click();
  await expect(status).toContainText("Voting is open");
  await expect(organizer.getByTestId("votes-Lisbon")).toHaveText("1 vote");

  // The board: text, never markup.
  const board = organizer.getByRole("region", { name: "Message board" });
  await board.getByLabel("Write a message").fill("<script>boom</script> hi");
  await board.getByRole("button", { name: "Post message" }).click();
  const messages = board.getByRole("list", { name: "Messages" });
  await expect(messages).toContainText("<script>boom</script> hi");
  await expect(messages).toContainText("Olive");

  await friend.reload();
  await friend.waitForLoadState("networkidle");
  const friendBoard = friend.getByRole("region", { name: "Message board" });
  await expect(friendBoard).toContainText("<script>boom</script> hi");
  // Bee cannot delete Olive's message, but can post their own and delete it.
  await expect(
    friendBoard.getByRole("button", { name: "Delete message by Olive" }),
  ).toHaveCount(0);
  await friendBoard.getByLabel("Write a message").fill("see you there");
  await friendBoard.getByRole("button", { name: "Post message" }).click();
  await expect(friendBoard).toContainText("see you there");
  await friendBoard
    .getByRole("button", { name: "Delete message by Bee" })
    .click();
  await expect(friendBoard).not.toContainText("see you there");
});
