/**
 * What goes wrong, end to end (UX redesign §11.4): the AI provider's
 * daily limit (Striker moves on to the next provider), the sender not
 * answering (a plain message and Try again), and a contact without a first
 * name (fixed inline in Review).
 */
import { expect, test } from "./fixtures";
import { hashOf, importAndStart } from "./steps";
import { page as html } from "./world";

test.setTimeout(120_000);

test.describe("AI quota", () => {
  test.use({ seed: "profile", connected: true });

  test("Gemini's daily limit is used up: research and the line come from Groq", async ({ page, app, world, store }) => {
    world.ai.geminiQuota = true;
    await store({ aiProviders: [{ id: "groq", key: "gsk_e2eTestKey0123456789", model: "openai/gpt-oss-120b", enabled: true }] });
    world.sites["https://new.example/"] = html("Newco", "Newco streams every payment event through Kafka.");
    await importAndStart(page, app, "email,first_name,last_name,company\ncy@new.example,Cy,Park,Newco", 1);
    await page.getByRole("button", { name: "Next: Write 1 email →" }).click();
    await expect(page.getByRole("status").filter({ hasText: /ready/ })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("status").filter({ hasText: /ready/ })).toHaveText("1 email ready: 1 with a personal line. Next: Review.");
    // Gemini is asked once; after its daily-limit answer the rest goes straight to Groq.
    expect(world.ai.calls.filter((c) => c.provider === "gemini").map((c) => c.kind)).toEqual(["research"]);
    expect(world.ai.calls.filter((c) => c.provider === "groq").map((c) => c.kind)).toEqual(["research", "lines"]);
    await expect(page.locator(".pane-detail")).toContainText("Newco streams every payment event through Kafka, and I built a streaming platform on Kafka at Luxoft.");
  });
});

test.describe("sender offline", () => {
  test.use({ seed: "drafted", connected: true });

  test("says the sender isn't answering, and Try again works once it is back", async ({ page, app, world }) => {
    // Opened while the sender is unreachable: a plain warning, Try again and Open Settings.
    world.sender.offline = true;
    await page.goto(app("/campaigns/current/send"));
    await expect(page.getByText("Your sender isn't connected or didn't answer.")).toBeVisible({ timeout: 60_000 });
    world.sender.offline = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("Your sender isn't connected or didn't answer.")).toHaveCount(0);
    await expect(page.getByText("Test mode: only your test addresses receive email")).toBeVisible();

    // Lost while sending: the message, nothing queued, and Try again queues it once.
    world.sender.offline = true;
    await page.getByRole("button", { name: "Send 1 approved email →" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Couldn't reach Google" });
    await expect(alert).toHaveText(/Couldn't reach Google\. Check your connection and try again\. Nothing is sent twice if you try again\./, { timeout: 60_000 });
    expect(world.sender.rt.queueRows()).toEqual([]);
    world.sender.offline = false;
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => hashOf(page)).toMatch(/^#\/campaigns\/(?!current)[^/]+\/send$/);
    await expect(page.getByText(/^Queued 1 email in your Sheet/)).toBeVisible();
    expect(world.sender.rt.queueRows().map((r) => [r.to, r.status])).toEqual([["bo@beta.example", "queued"]]);
  });
});

test.describe("missing first name", () => {
  test.use({ seed: "profile", connected: true });

  test("Review asks for the name inline and the email uses it", async ({ page, app, store }) => {
    // A template whose greeting needs {first_name}, with no fallback.
    await store({
      emailTemplate: {
        subject: "Backend engineer interested in {company}",
        body: "Hi {first_name},\n\nI'm a backend engineer and I follow {company}'s work.\n{personal_line}\n\nWould you be open to a short chat?\n\nBest regards,",
        fallbacks: { company: { mode: "text", text: "your team" } },
        savedAt: new Date().toISOString(),
      },
    });
    await importAndStart(page, app, "email,first_name,last_name,company\ndana@new.example,,Lee,Newco", 1);
    await page.getByRole("button", { name: "Next: Write 1 email →" }).click();
    await page.getByRole("link", { name: /^Next: Review/ }).click();
    await expect.poll(() => hashOf(page)).toBe("#/campaigns/current/review");
    const fix = page.getByRole("group", { name: "Fix the missing first name" });
    await expect(fix).toContainText("Your template needs a first name, and dana@new.example has none.");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await fix.getByLabel("First name for dana@new.example").fill("Dana");
    await fix.getByRole("button", { name: "Use this name" }).click();
    await expect(page.locator(".inbox-body")).toContainText("Hi Dana,");
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("1 of 1 approved")).toBeVisible();
  });
});
