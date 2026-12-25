import { expect, test } from "@playwright/test";
import { createGroup, newEmail, signIn } from "./auth.ts";

// The server runs with a built-in fake model (AI_SUGGESTIONS_FAKE=1), so no
// real request is made.
test("asks for AI suggestions, marks them, and lets a member remove one", async ({
  page,
}) => {
  await signIn(page, newEmail());
  await createGroup(page);
  await page.waitForLoadState("networkidle");

  const ai = page.getByRole("region", { name: "AI suggestions" });
  await ai.getByLabel("Suggestion start date").fill("2027-06-01");
  await ai.getByLabel("Suggestion end date").fill("2027-06-05");
  // The first request needs the 18 or older confirmation.
  await ai.getByRole("button", { name: "Suggest destinations" }).click();
  await expect(ai.getByRole("alert")).toContainText("18 or older");
  await ai.getByLabel("I'm 18 or older").check();
  await ai.getByRole("button", { name: "Suggest destinations" }).click();
  await expect(ai.getByRole("status")).toContainText("Added 3 AI suggestions");

  const lisbon = page.getByRole("region", { name: "Option Lisbon (sample)" });
  await expect(lisbon).toBeVisible();
  await expect(lisbon.getByText("AI", { exact: true })).toBeVisible();
  await expect(lisbon).toContainText("Suggested by AI suggestion");
  await expect(lisbon).toContainText("A sample pitch for Lisbon.");
  await expect(lisbon).toContainText("Estimates, not live prices");
  await expect(lisbon).toContainText("Estimate $800 to $1400");

  await lisbon
    .getByRole("button", { name: "Delete option Lisbon (sample)" })
    .click();
  await lisbon
    .getByRole("button", { name: "Confirm delete Lisbon (sample)" })
    .click();
  await expect(lisbon).toHaveCount(0);
});
