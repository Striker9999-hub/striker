// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ProfileApp } from "@/entrypoints/profile/ProfileApp";
import { geminiTransport, resetGeminiModelCache } from "@/utils/gemini";
import { loadConsent, loadPreferences, loadProfileState, loadSample, loadTemplate } from "@/utils/profileStore";
import { saveGeminiKey } from "@/utils/settings";
import { makeDocx, p } from "../helpers/fixtures";

const KEY = `AIza${"k".repeat(35)}`;
const realFetch = geminiTransport.fetch;
let sentBodies: string[];

const RESUME = `Jane Doe
jane.doe@gmail.com | +44 20 7946 0958
12 Baker Street, London NW1 6XE
Senior Software Engineer
Skills: TypeScript, React
Acme GmbH, Senior Engineer, 2019-2023
Cut page load time by 40% for 2 million users`;

const GEMINI_PROFILE = {
  name: "Jane Doe",
  headline: "Senior Software Engineer",
  skills: [
    { name: "TypeScript", evidence: "TypeScript" },
    { name: "Kubernetes", evidence: "Kubernetes" },
  ],
  experience: [{ title: "Senior Engineer", company: "Acme GmbH", start: "2019", end: "2023", highlights: [{ text: "Cut page load time by 40% for 2 million users", evidence: "Cut page load time by 40% for 2 million users" }] }],
  projects: [],
  achievements: [],
  education: [],
};

function fakeGemini(profile: unknown = GEMINI_PROFILE) {
  geminiTransport.fetch = async (url, init) => {
    if (url.includes("/models?")) return Response.json({ models: [] });
    sentBodies.push(String(init?.body));
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(profile) }] } }] });
  };
}

beforeEach(async () => {
  fakeBrowser.reset();
  resetGeminiModelCache();
  sentBodies = [];
  await saveGeminiKey(KEY);
  fakeGemini();
});
afterEach(() => {
  cleanup();
  geminiTransport.fetch = realFetch;
});

async function pasteResume(user: ReturnType<typeof userEvent.setup>, text = RESUME) {
  render(<ProfileApp />);
  await user.click(await screen.findByLabelText("Or paste your resume text"));
  await user.paste(text);
  await user.click(screen.getByRole("button", { name: "Use pasted text" }));
}

describe("resume → confirmed profile", () => {
  it("removes contact details, asks for consent once, flags unsupported items and confirms", async () => {
    const user = userEvent.setup();
    await pasteResume(user);

    const removed = await screen.findByRole("list", { name: "Removed before sending" });
    expect(within(removed).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Email: jane.doe@gmail.com",
      "Address: 12 Baker Street, London NW1 6XE",
      "Phone: +44 20 7946 0958",
    ]);
    const sendBox = screen.getByLabelText("Text that will be sent") as HTMLTextAreaElement;
    expect(sendBox.value).not.toMatch(/gmail|7946|Baker/);

    const send = screen.getByRole("button", { name: "Send to Gemini" });
    expect(send).toHaveProperty("disabled", true); // consent first
    expect(sentBodies).toHaveLength(0);
    await user.click(screen.getByLabelText("I agree"));
    await user.click(send);

    await screen.findByRole("heading", { name: "Check your profile" });
    expect(sentBodies).toHaveLength(1);
    expect(sentBodies[0]).not.toMatch(/gmail|7946|Baker Street/);
    expect(sentBodies[0]).toContain("[removed]");
    expect(await loadConsent()).not.toBeNull();

    // Kubernetes isn't in the resume: flagged, and confirming waits for it.
    expect(screen.getByText(/1 item isn't supported by your resume text/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Confirm profile" });
    expect(confirm).toHaveProperty("disabled", true);
    expect(screen.getByText("Not found in your resume: check or remove.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove Kubernetes" }));
    expect(confirm).toHaveProperty("disabled", false);
    await user.click(confirm);

    await screen.findByText(/Edits below are saved straight away/);
    const state = await loadProfileState();
    expect(state.draft).toBeNull();
    expect(state.confirmed?.skills.map((s) => s.name)).toEqual(["TypeScript"]);
    expect(JSON.stringify(await browser.storage.local.get(null))).not.toMatch(/gmail|7946|Baker Street/);
  });

  it("'Keep as is' makes a flagged item the user's own; edits to the confirmed profile save straight away", async () => {
    const user = userEvent.setup();
    await pasteResume(user);
    await user.click(await screen.findByLabelText("I agree"));
    await user.click(screen.getByRole("button", { name: "Send to Gemini" }));
    await screen.findByRole("heading", { name: "Check your profile" });
    await user.click(screen.getByRole("button", { name: "Keep as is" }));
    expect(screen.getAllByText("your own")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    await screen.findByText(/Edits below are saved straight away/);
    // Confirmed: the section is back to its one line; open it again from the row.
    await waitFor(() => expect(screen.getByRole("button", { name: "Resume" }).getAttribute("aria-expanded")).toBe("false"));
    await user.click(screen.getByRole("button", { name: "Resume" }));

    const headline = screen.getByLabelText("Headline");
    await user.clear(headline);
    await user.type(headline, "Staff Engineer");
    await waitFor(async () => expect((await loadProfileState()).confirmed?.headline).toBe("Staff Engineer"));
    expect((await loadProfileState()).confirmed?.skills.find((s) => s.name === "Kubernetes")?.origin).toBe("own");
  });

  it("asks consent only once and keeps the confirmed profile while a new draft is checked", async () => {
    const user = userEvent.setup();
    await pasteResume(user);
    await user.click(await screen.findByLabelText("I agree"));
    await user.click(screen.getByRole("button", { name: "Send to Gemini" }));
    await user.click(await screen.findByRole("button", { name: "Remove Kubernetes" }));
    await user.click(screen.getByRole("button", { name: "Confirm profile" }));
    await screen.findByText(/Edits below are saved straight away/);
    // Confirmed: the section is back to its one line; open it again from the row.
    await waitFor(() => expect(screen.getByRole("button", { name: "Resume" }).getAttribute("aria-expanded")).toBe("false"));
    await user.click(screen.getByRole("button", { name: "Resume" }));

    await user.click(screen.getByRole("button", { name: "Read a new resume" }));
    await user.click(screen.getByLabelText("Or paste your resume text"));
    await user.paste(RESUME.replace("Jane Doe", "Jane Q. Doe"));
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    expect(screen.queryByLabelText("I agree")).toBeNull();
    expect(screen.getByText(/You agreed on/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Send to Gemini" }));
    await screen.findByText(/Your current confirmed profile stays in use/);
    const state = await loadProfileState();
    expect(state.confirmed?.skills).toHaveLength(1);
    expect(state.draft).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Discard this draft" }));
    await screen.findByText(/Edits below are saved straight away/);
    expect((await loadProfileState()).draft).toBeNull();
  });

  it("reads a DOCX upload", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    const bytes = await makeDocx(RESUME.split("\n").map(p).join(""));
    await user.upload(await screen.findByLabelText("Resume file"), new File([bytes as BlobPart], "cv.docx"));
    const box = (await screen.findByLabelText("Text that will be sent")) as HTMLTextAreaElement;
    expect(box.value).toContain("Senior Software Engineer");
    expect(box.value).not.toContain("gmail");
  });

  it("explains unusable files and Gemini errors, keeping the text for a retry", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<ProfileApp />);
    await user.upload(await screen.findByLabelText("Resume file"), new File(["hello"], "cv.txt"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Choose a PDF or Word/);

    geminiTransport.fetch = async (url) => (url.includes("/models?") ? Response.json({ models: [] }) : new Response("", { status: 429 }));
    await user.click(screen.getByLabelText("Or paste your resume text"));
    await user.paste(RESUME);
    await user.click(screen.getByRole("button", { name: "Use pasted text" }));
    await user.click(await screen.findByLabelText("I agree"));
    await user.click(screen.getByRole("button", { name: "Send to Gemini" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/limiting requests right now/);
    expect(screen.getByLabelText("Text that will be sent")).toBeTruthy();
  });

  it("needs a Gemini key", async () => {
    await saveGeminiKey("");
    const user = userEvent.setup();
    await pasteResume(user);
    await user.click(await screen.findByLabelText("I agree"));
    expect(screen.getByText(/Add your Gemini API key in/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send to Gemini" })).toHaveProperty("disabled", true);
  });
});

describe("sample email", () => {
  it("detects the structure, warns, and saves with the chosen tone", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    await user.click(await screen.findByLabelText("Your sample email"));
    await user.paste("Hi Anna,\n\nI build routing tools at Beta and cut planning time in half. See https://a.dev and https://b.dev and https://c.dev.\n\nWould you be open to a short chat?\n\nBest,\nJane");
    const greeting = screen.getByLabelText("Greeting") as HTMLInputElement;
    expect(greeting.value).toBe("Hi {first_name},");
    expect(greeting.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText(/is filled in per contact/)).toBeTruthy();
    expect((screen.getByLabelText("Call to action") as HTMLInputElement).value).toBe("Would you be open to a short chat?");
    expect(screen.getByText(/More than 2 links/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save sample email" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Pick a tone.");
    await user.click(screen.getByLabelText("Direct"));
    await user.click(screen.getByRole("button", { name: "Save sample email" }));
    await screen.findByText("Sample email saved.");
    expect(await loadSample()).toMatchObject({ greeting: "Hi {first_name},", closing: "Best,", tone: "direct" });
  });

  it("keeps an optional example subject, refusing a fake Re:", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    await user.click(await screen.findByLabelText("Your sample email"));
    await user.paste("Hi Anna,\n\nI build routing tools at Beta and cut planning time in half for our customers.\n\nWould you be open to a short chat?\n\nBest,\nJane");
    await user.click(screen.getByLabelText("Direct"));
    await user.type(screen.getByLabelText("Example subject (optional)"), "Re: routing");
    await user.click(screen.getByRole("button", { name: "Save sample email" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Example subject: Don't start with “Re:”/);
    await user.clear(screen.getByLabelText("Example subject (optional)"));
    await user.type(screen.getByLabelText("Example subject (optional)"), "Your routing talk");
    await user.click(screen.getByRole("button", { name: "Save sample email" }));
    await screen.findByText("Sample email saved.");
    expect((await loadSample())!.exampleSubject).toBe("Your routing talk");
  });
});

describe("email template (FR30)", () => {
  it("checks placeholders, sets fallbacks, previews and saves", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    await user.click(await screen.findByLabelText("Subject template"));
    await user.paste("Your work at {company}");
    await user.click(screen.getByLabelText("Template text (greeting to closing)"));
    await user.paste("Hi {name},\n\nI follow {company}.\n{personal_line}\n\nWould you have 15 minutes?\n\nBest regards,");
    const checks = screen.getByRole("list", { name: "Template checks" });
    expect(checks.textContent).toMatch(/\{name\} isn't a placeholder/);
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/\{name\} isn't a placeholder/);
    expect(await loadTemplate()).toBeNull();

    // Fix the placeholder: {first_name} gets a fallback.
    const body = screen.getByLabelText("Template text (greeting to closing)") as HTMLTextAreaElement;
    await user.clear(body);
    await user.click(body);
    await user.paste("Hi {first_name},\n\nI follow {company}.\n{personal_line}\n\nWould you have 15 minutes?\n\nBest regards,");
    expect(screen.queryByRole("list", { name: "Template checks" })).toBeNull();
    const group = screen.getByRole("group", { name: "When a contact has no…" });
    expect(within(group).getAllByRole("textbox").map((t) => t.getAttribute("aria-label"))).toEqual(["Text to use without a first name", "Text to use without a company"]);
    await user.click(within(group).getAllByLabelText("use instead")[0]!);
    await user.type(within(group).getByLabelText("Text to use without a first name"), "there");
    await user.click(screen.getByText(/Preview for an example contact/));
    expect(screen.getByLabelText("Template preview").textContent).toBe(
      "Subject: Your work at Acme Robotics\n\nHi Alex,\n\nI follow Acme Robotics.\n\nWould you have 15 minutes?\n\nBest regards,\n\n[your signature]\n\n[opt-out line]",
    );
    await user.click(screen.getByRole("button", { name: "Save template" }));
    await screen.findByText("Template saved.");
    expect(await loadTemplate()).toMatchObject({ subject: "Your work at {company}", fallbacks: { first_name: { mode: "text", text: "there" }, company: { mode: "skip" } } });
  });

  it("shows a saved template again", async () => {
    const { saveTemplate } = await import("@/utils/profileStore");
    await saveTemplate({ subject: "Hello {company}", body: "Hi {first_name},\n\nBest,", fallbacks: { first_name: { mode: "text", text: "there" } } });
    render(<ProfileApp />);
    await waitFor(() => expect((screen.getByLabelText("Subject template") as HTMLInputElement).value).toBe("Hello {company}"));
    expect((screen.getByLabelText("Text to use without a first name") as HTMLInputElement).value).toBe("there");
  });
});

describe("preferences", () => {
  it("shows field errors, then saves and notes removed tracking", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    await user.click(await screen.findByRole("button", { name: "Save preferences" }));
    await screen.findByText("Fix the highlighted fields.");
    expect(screen.getByText("Enter your name as recipients should see it.")).toBeTruthy();
    expect(screen.queryByText(/target role/)).toBeNull(); // optional now

    await user.type(screen.getByLabelText("Your name"), "Jane Doe");
    await user.type(screen.getByLabelText(/Target roles/), "Product Manager");
    await user.selectOptions(screen.getByLabelText("Seniority"), "senior");
    await user.type(screen.getByLabelText(/Where you can work/), "Germany");
    await user.type(screen.getByLabelText(/Portfolio link/), "jane.dev?utm_source=cv");
    await user.type(screen.getByLabelText(/Signature/), "J. Doe\nhttps://a.dev\nhttps://b.dev");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByText(/must contain your name/)).toBeTruthy();
    expect(screen.getByText(/at most 1 link in the signature/)).toBeTruthy();

    const sig = screen.getByLabelText(/Signature/);
    await user.clear(sig);
    await user.type(sig, "Jane Doe\nhttps://jane.dev");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await screen.findByText("Preferences saved.");
    expect(screen.getByText("Portfolio link: removed tracking (utm_source).")).toBeTruthy();
    expect(await loadPreferences()).toMatchObject({ yourName: "Jane Doe", portfolioUrl: "https://jane.dev", signature: "Jane Doe\nhttps://jane.dev" });
  });

  it("the opt-out line: the default, never empty, a gentle warning, saved trimmed (sender 1.7.0)", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    const line = (await screen.findByLabelText(/Opt-out line/)) as HTMLInputElement;
    expect(line.value).toBe("If the timing isn't right, just let me know and I'll hold off for now.");
    await user.type(screen.getByLabelText("Your name"), "Jane Doe");
    await user.type(screen.getByLabelText(/Target roles/), "Product Manager");
    await user.selectOptions(screen.getByLabelText("Seniority"), "senior");
    await user.type(screen.getByLabelText(/Where you can work/), "Germany");
    await user.type(screen.getByLabelText(/Signature/), "Jane Doe");
    await user.clear(line);
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByText("Write an opt-out line.")).toBeTruthy();
    await user.type(line, "Have a great week!");
    expect(screen.getByRole("note").textContent).toMatch(/may not tell the reader that a reply stops further emails/);
    await user.click(screen.getByRole("button", { name: "Use the default" }));
    expect(screen.queryByRole("note")).toBeNull();
    await user.clear(line);
    await user.type(line, "  If now isn't a good time, just reply and I won't write again. ");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await screen.findByText("Preferences saved.");
    expect((await loadPreferences())?.optOutLine).toBe("If now isn't a good time, just reply and I won't write again.");
  });

  it("the opt-out line can be turned off, with a note about spam reports (sender 1.12.0)", async () => {
    const user = userEvent.setup();
    render(<ProfileApp />);
    const box = (await screen.findByLabelText("Add an opt-out line to every email")) as HTMLInputElement;
    expect(box.checked).toBe(true);
    await user.type(screen.getByLabelText("Your name"), "Jane Doe");
    await user.type(screen.getByLabelText(/Signature/), "Jane Doe");
    await user.click(box);
    expect(screen.queryByLabelText(/Opt-out line/)).toBeNull();
    expect(screen.getByRole("note").textContent).toBe("Emails without an easy way to opt out get more spam reports.");
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await screen.findByText("Preferences saved.");
    expect(await loadPreferences()).toMatchObject({ optOutOff: true, optOutLine: "If the timing isn't right, just let me know and I'll hold off for now." });
  });
});
