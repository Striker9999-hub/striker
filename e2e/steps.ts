/** Shared steps for the end-to-end tests. */
import { expect, type Page } from "@playwright/test";

export const hashOf = (page: Page) => page.evaluate(() => location.hash);

/** Imports a CSV in Contacts and starts a campaign with the new list (opens Write). */
export async function importAndStart(page: Page, app: (r: string) => string, csv: string, rows: number): Promise<void> {
  await page.goto(app("/contacts"));
  await page.getByLabel("CSV file", { exact: true }).setInputFiles({ name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
  await page.getByRole("button", { name: /^Next: Check/ }).click();
  await page.getByRole("button", { name: new RegExp(`^Next: Import ${rows}`) }).click();
  await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Start a campaign with this list" }).click();
  await expect.poll(() => hashOf(page)).toBe("#/campaigns/current/write");
}
