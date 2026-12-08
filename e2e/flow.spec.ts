/**
 * The core path end to end (UX redesign §11.4): import a CSV, research,
 * write, review, approve, send now, delete the campaign. The sender is the
 * real Apps Script bundle; websites and AI are fakes (e2e/world.ts).
 */
import { expect, test } from "./fixtures";
import { page as html } from "./world";

test.use({ seed: "profile", connected: true });
test.setTimeout(180_000);

test("smoke: Home talks to the real sender bundle", async ({ page, app, world }) => {
  await page.goto(app("/home"));
  await expect(page.getByText("Sender connected")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Running" })).toBeVisible();
  expect(world.sender.actions).toContain("getStatus");
});

const CSV = ["email,first_name,last_name,company,title", "cy@new.example,Cy,Park,Newco,CTO", "bo@beta.example,Bo,Berg,Beta,Engineering Manager"].join("\n");

test("import CSV → research → review → approve → send now → delete campaign", async ({ page, app, world }) => {
  world.sites["https://new.example/"] = html(
    "Newco",
    "Newco builds payment software for small shops across Europe.",
    "Newco streams every payment event through Kafka.",
    "Shops connect to Newco through a public API.",
  );

  // Import
  await page.goto(app("/contacts"));
  await page.getByLabel("CSV file", { exact: true }).setInputFiles({ name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
  await page.getByRole("button", { name: /^Next: Check/ }).click();
  await page.getByRole("button", { name: /^Next: Import 2/ }).click();
  await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
  await page.getByRole("button", { name: "Start a campaign with this list" }).click();

  // Starting from the list picks its people and opens Write.
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/campaigns/current/write");
  await page.getByRole("button", { name: "Next: Write 2 emails →" }).click();
  await expect(page.getByRole("status").filter({ hasText: /emails ready/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("status").filter({ hasText: /emails ready/ })).toHaveText("2 emails ready: 1 with a personal line, 1 template only (no facts found). Next: Review.");
  expect(world.ai.calls.map((c) => c.kind)).toEqual(["research", "lines"]);
  const companies = page.getByRole("list", { name: "Companies" });
  await companies.getByRole("button", { name: /Newco/ }).click();
  await expect(page.getByText("Newco streams every payment event through Kafka.").first()).toBeVisible();
  // The line links the checked fact to an About you achievement; the subject is the company's own.
  const detail = page.locator(".pane-detail");
  await expect(detail).toContainText("Newco streams every payment event through Kafka, and I built a streaming platform on Kafka at Luxoft.");
  await expect(detail).toContainText("Kafka work at Newco");

  // Review: both emails, approve them
  await page.getByRole("link", { name: "Next: Review 2 emails →" }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/campaigns/current/review");
  const email = page.locator(".inbox-body");
  await expect(email).toContainText("I built a streaming platform on Kafka at Luxoft.");
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("list").filter({ hasText: "Bo Berg" }).getByText("Approved")).toBeVisible();
  await page.getByRole("button", { name: /Bo Berg/ }).click();
  await expect(page.getByText("Backend engineer interested in Beta")).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("2 of 2 approved")).toBeVisible();

  // Send & track
  await page.getByRole("link", { name: /^Next: Send/ }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/campaigns/current/send");
  await expect(page.getByText("Test mode: only your test addresses receive email")).toBeVisible();
  await page.getByRole("button", { name: "Send 2 approved emails →" }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/campaigns\/(?!current)[^/]+\/send$/);
  expect(world.sender.actions).toContain("addToQueue");
  expect(world.sender.rt.queueRows().map((r) => [r.to, r.subject, r.status])).toEqual([
    ["cy@new.example", "Kafka work at Newco", "queued"],
    ["bo@beta.example", "Backend engineer interested in Beta", "queued"],
  ]);

  // Send now: the Sheet sends them on its next runs (the 5-minute minimum gap still applies).
  await page.getByRole("button", { name: "Send all 2 now" }).click();
  const confirm = page.getByRole("dialog", { name: "Send 2 emails now?" });
  await confirm.getByRole("button", { name: /^Send/ }).click();
  await expect(confirm).toHaveCount(0);
  expect(world.sender.actions).toContain("sendNow");
  world.sender.tick();
  world.sender.rt.now += 6 * 60_000;
  world.sender.tick();
  expect(world.sender.sent().map((m) => [m.to, m.subject])).toEqual([
    ["cy@new.example", "Kafka work at Newco"],
    ["bo@beta.example", "Backend engineer interested in Beta"],
  ]);
  expect(world.sender.sent()[0]!.body).toContain("I built a streaming platform on Kafka at Luxoft.");
  await page.reload();
  await expect(page.getByText("2 of 2 sent")).toBeVisible();

  // Delete the campaign: gone from the Sheet's queue and from Campaigns.
  await page.getByRole("button", { name: "Delete campaign" }).first().click();
  const del = page.getByRole("dialog", { name: "Delete this campaign? This can't be undone." });
  await del.getByRole("button", { name: "Delete campaign" }).click();
  await expect(del).toHaveCount(0);
  expect(world.sender.actions).toContain("deleteCampaign");
  await expect(page.getByText(/^Campaign deleted\. 2 emailed addresses are remembered, so Striker won't email them again\./)).toBeVisible();
  expect(world.sender.rt.queueRows()).toEqual([]);
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(page.getByText("No campaigns yet")).toBeVisible();
});
