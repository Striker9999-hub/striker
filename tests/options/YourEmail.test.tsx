// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { YourEmailSections } from "@/entrypoints/profile/ProfileApp";
import { menuFor } from "@/screens/AppShell";
import { loadAboutYou } from "@/utils/profileStore";
import { seedDrafting } from "../helpers/draftFixtures";

beforeEach(() => fakeBrowser.reset());
afterEach(cleanup);

describe("Settings → Your email (UX redesign §10.1)", () => {
  it("About you comes filled from the resume, and saving keeps exactly what's shown", async () => {
    await seedDrafting();
    await fakeBrowser.storage.local.remove("aboutYou");
    const user = userEvent.setup();
    render(<YourEmailSections />);
    const box = within(await screen.findByRole("region", { name: "About you" }));
    expect(box.getByText("Filled from your resume. Check it, then save.")).toBeTruthy();
    expect((box.getByLabelText("Your role") as HTMLInputElement).value).toBe("Backend engineer");
    expect((box.getByLabelText("Achievement 1") as HTMLInputElement).value).toBe("Built a streaming platform on Kafka");
    await user.type(box.getByLabelText("Achievement 2 (optional)"), "Mentored 4 engineers");
    await user.click(box.getByRole("button", { name: "Save About you" }));
    expect((await box.findByRole("status")).textContent).toContain("only these facts about you");
    expect(await loadAboutYou()).toMatchObject({ role: "Backend engineer", achievements: ["Built a streaming platform on Kafka", "Mentored 4 engineers"], fromResume: true });
  });

  it("without a resume you type it; a missing achievement says what to add", async () => {
    const user = userEvent.setup();
    render(<YourEmailSections />);
    const box = within(await screen.findByRole("region", { name: "About you" }));
    await user.type(box.getByLabelText("Your role"), "Data engineer");
    await user.click(box.getByRole("button", { name: "Save About you" }));
    expect(box.getByRole("alert").textContent).toMatch(/at least one real achievement/);
    expect(await loadAboutYou()).toBeNull();
  });

  it("Profile is no longer in the menu: its links open Settings", () => {
    expect(menuFor("/profile/template")).toBe("/settings");
  });
});
