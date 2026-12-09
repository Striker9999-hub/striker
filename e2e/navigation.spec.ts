/**
 * Back/forward navigation (UI polish §5): every page and campaign step is a
 * history entry, so the browser's Back/Forward (mouse buttons 4/5,
 * Alt+←/→) move between them; Backspace never navigates; unsaved edits ask
 * before leaving.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const hash = (page: Page) => page.evaluate(() => location.hash);
const heading = (page: Page) => page.locator("main h1").first();

async function mouseButton(page: Page, button: "back" | "forward") {
  const cdp = await page.context().newCDPSession(page);
  for (const type of ["mousePressed", "mouseReleased"] as const) {
    await cdp.send("Input.dispatchMouseEvent", { type, x: 600, y: 400, button, clickCount: 1 });
  }
}

test("menu pages: Back and Forward walk the history", async ({ page, app }) => {
  await page.goto(app("/home"));
  await expect(heading(page)).toHaveText("Home");
  const nav = page.getByRole("navigation", { name: "Striker" });
  await nav.getByRole("link", { name: "Campaigns" }).click();
  await expect(heading(page)).toHaveText("Campaigns");
  await nav.getByRole("link", { name: "Contacts" }).click();
  await expect(heading(page)).toHaveText("Contacts");

  await page.goBack();
  await expect(heading(page)).toHaveText("Campaigns");
  await page.goBack();
  await expect(heading(page)).toHaveText("Home");
  await page.goForward();
  await expect(heading(page)).toHaveText("Campaigns");
  expect(await hash(page)).toBe("#/campaigns");
});

test("campaign steps are history entries", async ({ page, app }) => {
  await page.goto(app("/campaigns/current/review"));
  const steps = page.getByRole("list", { name: "Campaign steps" });
  await steps.getByRole("link", { name: /Write/ }).click();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/write");
  await steps.getByRole("link", { name: /Recipients/ }).click();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/recipients");
  await page.goBack();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/write");
  await page.goBack();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/review");
  await page.goForward();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/write");
});

test("Alt+← and Alt+→ go back and forward", async ({ page, app }) => {
  await page.goto(app("/home"));
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Settings" }).click();
  await expect(heading(page)).toHaveText("Settings");
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(heading(page)).toHaveText("Home");
  await page.keyboard.press("Alt+ArrowRight");
  await expect(heading(page)).toHaveText("Settings");
});

test("mouse Back and Forward buttons (real input events) move exactly one step", async ({ page, app }) => {
  await page.goto(app("/home"));
  const nav = page.getByRole("navigation", { name: "Striker" });
  await nav.getByRole("link", { name: "Campaigns" }).click();
  await expect(heading(page)).toHaveText("Campaigns");
  await nav.getByRole("link", { name: "Contacts" }).click();
  await expect(heading(page)).toHaveText("Contacts");
  await mouseButton(page, "back");
  await expect(heading(page)).toHaveText("Campaigns");
  await page.waitForTimeout(300);
  await expect(heading(page)).toHaveText("Campaigns");
  await mouseButton(page, "back");
  await expect(heading(page)).toHaveText("Home");
  await mouseButton(page, "forward");
  await expect(heading(page)).toHaveText("Campaigns");
  await page.waitForTimeout(300);
  await expect(heading(page)).toHaveText("Campaigns");
});

test("mouse buttons 3 and 4 work through the app's own listener (when Chrome doesn't navigate)", async ({ page, app }) => {
  await page.goto(app("/home"));
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Settings" }).click();
  await expect(heading(page)).toHaveText("Settings");
  // DOM events only: no browser navigation of its own, so only the fallback can move.
  const press = (button: number) =>
    page.evaluate((b) => {
      const down = new MouseEvent("mousedown", { button: b, bubbles: true, cancelable: true });
      const up = new MouseEvent("mouseup", { button: b, bubbles: true, cancelable: true });
      document.body.dispatchEvent(down);
      document.body.dispatchEvent(up);
      return [down.defaultPrevented, up.defaultPrevented];
    }, button);
  expect(await press(3)).toEqual([true, true]);
  await expect(heading(page)).toHaveText("Home");
  expect(await press(4)).toEqual([true, true]);
  await expect(heading(page)).toHaveText("Settings");
});

test("campaign steps: mouse Back returns to the previous step", async ({ page, app }) => {
  await page.goto(app("/campaigns/current/review"));
  await page.getByRole("list", { name: "Campaign steps" }).getByRole("link", { name: /Write/ }).click();
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/write");
  await mouseButton(page, "back");
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/review");
  await mouseButton(page, "forward");
  await expect.poll(() => hash(page)).toBe("#/campaigns/current/write");
});

test("Backspace never navigates", async ({ page, app }) => {
  await page.goto(app("/home"));
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Campaigns" }).click();
  await expect(heading(page)).toHaveText("Campaigns");
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(300);
  expect(await hash(page)).toBe("#/campaigns");
});

test("unsaved edits ask before leaving, by link or by Back", async ({ page, app }) => {
  await page.goto(app("/home"));
  await expect(heading(page)).toHaveText("Home");
  await page.evaluate(() => (location.hash = "#/settings/template"));
  const subject = page.getByLabel("Subject template");
  await subject.fill("A changed subject for {company}");

  // A menu link: Stay keeps the page and the text.
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Home" }).click();
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Stay" }).click();
  expect(await hash(page)).toBe("#/settings/template");
  await expect(subject).toHaveValue("A changed subject for {company}");

  // Back: Stay again, then leave for real.
  await page.goBack();
  await expect(dialog).toBeVisible();
  await expect.poll(() => hash(page)).toBe("#/settings/template");
  await dialog.getByRole("button", { name: "Stay" }).click();
  await expect(subject).toHaveValue("A changed subject for {company}");
  await page.goBack();
  await dialog.getByRole("button", { name: "Leave without saving" }).click();
  await expect(heading(page)).toHaveText("Home");
});

test("saved edits leave without asking", async ({ page, app }) => {
  await page.goto(app("/settings/template"));
  const subject = page.getByLabel("Subject template");
  await subject.fill("Saved subject for {company}");
  await page.getByRole("button", { name: "Save template" }).click();
  // Saved: the section goes back to its one line.
  await expect(page.getByRole("button", { name: "Email template", expanded: false })).toBeVisible();
  await page.getByRole("navigation", { name: "Striker" }).getByRole("link", { name: "Home" }).click();
  await expect(heading(page)).toHaveText("Home");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
