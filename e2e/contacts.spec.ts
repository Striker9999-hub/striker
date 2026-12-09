/** Contacts (10 Dec 2026): a re-imported file makes a full list, and the lists stay current. */
import { expect, test } from "./fixtures";

test.use({ seed: "drafted" });

test("a 4-row file with 3 known contacts makes a list of 4; the old list stays", async ({ page, app }) => {
  await page.goto(app("/contacts"));
  const csv = "email,first_name,last_name,company\nann@acme.example,Ann,Lee,Acme\nbo@beta.example,Bo,Berg,Beta\ncy@new.example,Cy,Park,Newco\ndee@delta.example,Dee,Do,Delta";
  await page.getByLabel("CSV file", { exact: true }).setInputFiles({ name: "test4.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByRole("button", { name: /^Next: Check/ }).click();
  await page.getByRole("button", { name: /^Next: Import/ }).click();
  await expect(page.getByRole("status")).toContainText('4 contacts in "test4": 1 new, 3 already in other lists (updated there too).');
  await page.getByRole("button", { name: "Open the list" }).click();
  const lists = page.getByRole("list", { name: "Your lists" });
  await expect(lists.getByRole("listitem")).toHaveCount(2);
  await expect(lists.getByRole("button", { name: /^Leads 3 contacts/ })).toBeVisible();
  await expect(lists.getByRole("button", { name: /^test4 4 contacts/ })).toBeVisible();
  await expect(page.getByText(/^4 contacts · 4 selected for campaigns/)).toBeVisible();
  await expect(page.locator("table.grid tbody tr")).toHaveCount(4);
  await expect(page.locator("table.grid tbody tr").first()).toContainText("Lee"); // last name has its own column
});
