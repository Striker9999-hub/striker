// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ContactsApp } from "@/entrypoints/contacts/ContactsApp";
import { connectSender } from "@/utils/connection";
import { loadContacts, loadLists, saveNewList } from "@/utils/contacts";
import { CODE, fakeTransport } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CSV = [
  "Name,Reach at,Organisation,Phone",
  "Ann Lee,ann@acme.com,Acme,PHONE-ANN",
  "Bob Stone,bob@acme.com,Acme,PHONE-BOB",
  "Cy,not-an-email,Gamma,PHONE-CY",
  "Info desk,info@beta.io,Beta,PHONE-INFO",
  "Di Ro,di@delta.net,Delta,PHONE-DI",
].join("\n");

function csvFile(text = CSV, name = "Fintech CTOs.csv") {
  return new File([text], name, { type: "text/csv" });
}

async function choose(user: ReturnType<typeof userEvent.setup>, file = csvFile()) {
  render(<ContactsApp />);
  await user.upload(await screen.findByLabelText("CSV file"), file);
  await screen.findByRole("heading", { name: "Match the columns" });
}

describe("contacts page", () => {
  it("imports a CSV: detects columns, previews verdicts, saves only valid rows", async () => {
    const user = userEvent.setup();
    await choose(user);

    // Email detected from the values; Name → Full name; Phone ignored.
    expect((screen.getByLabelText("Field for column Reach at") as HTMLSelectElement).value).toBe("email");
    expect(screen.getByText("detected from the values")).toBeTruthy();
    expect((screen.getByLabelText("Field for column Name") as HTMLSelectElement).value).toBe("fullName");
    expect((screen.getByLabelText("Field for column Phone") as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText("List name") as HTMLInputElement).value).toBe("Fintech CTOs");
    expect(screen.getByText(/doesn't split them/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("3 ready · 1 with warnings · 1 rejected")).toBeTruthy();
    expect(screen.getByText(/never corrects them/)).toBeTruthy();
    expect(screen.getByText('"not-an-email" isn\'t a valid email format.')).toBeTruthy();
    expect(screen.getByText("Shared mailbox, not a person.")).toBeTruthy();
    expect(screen.getAllByText("2 contacts at acme.com.")).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Rejected (1)" }));
    const rows = within(screen.getAllByRole("table").at(-1)!).getAllByRole("row");
    expect(rows).toHaveLength(2); // header + the rejected row

    await user.click(screen.getByRole("button", { name: 'Import 4 contacts into "Fintech CTOs"' }));
    expect(await screen.findByText(/4 contacts imported into "Fintech CTOs"\. 1 rejected rows were not imported\./)).toBeTruthy();

    const [list] = await loadLists();
    expect(list).toMatchObject({ name: "Fintech CTOs", fileName: "Fintech CTOs.csv", counts: { imported: 4, warned: 1, rejected: 1 } });
    const contacts = await loadContacts(list!.id);
    expect(contacts.map((c) => [c.row, c.email, c.fullName, c.company])).toEqual([
      [2, "ann@acme.com", "Ann Lee", "Acme"],
      [3, "bob@acme.com", "Bob Stone", "Acme"],
      [5, "info@beta.io", "Info desk", "Beta"],
      [6, "di@delta.net", "Di Ro", "Delta"],
    ]);
    // The ignored Phone column is never stored.
    expect(JSON.stringify(await browser.storage.local.get(null))).not.toContain("PHONE");
  });

  it("offers the rejected rows as a CSV download", async () => {
    const user = userEvent.setup();
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), "blob:rejected"));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(await screen.findByRole("button", { name: /^Import 4 contacts/ }));
    await user.click(await screen.findByRole("button", { name: "Download rejected rows (CSV)" }));
    expect(click).toHaveBeenCalledOnce();
    const text = await created[0]!.text();
    expect(text).toContain("row,Name,Reach at,Organisation,Phone,reason");
    expect(text).toContain("4,Cy,not-an-email,Gamma,PHONE-CY");
  });

  it("requires an Email column before previewing, and remembers the mapping for the same headers", async () => {
    const user = userEvent.setup();
    await choose(user, csvFile("Who,Where\nAnn,Acme\n"));
    expect(screen.getByText("Choose the column that holds email addresses.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Preview" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    // Re-map by hand once; the next file with the same headers reuses it.
    await choose(user, csvFile("Who,Where,Contact Info\nAnn,Acme,ann@acme.com\n", "a.csv"));
    await user.selectOptions(screen.getByLabelText("Field for column Where"), "company");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(await screen.findByRole("button", { name: /^Import 1 contact into/ }));
    await screen.findByRole("heading", { name: "Imported" });
    cleanup();
    await choose(user, csvFile("who,WHERE,contact info\nBob,Beta,bob@beta.io\n", "b.csv"));
    expect((screen.getByLabelText("Field for column WHERE") as HTMLSelectElement).value).toBe("company");
  });

  it("re-reads with another separator", async () => {
    const user = userEvent.setup();
    await choose(user, csvFile("Email;Name\nann@acme.com;Ann, Jr.\n"));
    expect((screen.getByLabelText("Columns are separated by") as HTMLSelectElement).value).toBe(";");
    await user.selectOptions(screen.getByLabelText("Columns are separated by"), ",");
    expect(screen.getByRole("rowheader", { name: "Email;Name" })).toBeTruthy();
  });

  it("explains files it can't import", async () => {
    const user = userEvent.setup();
    render(<ContactsApp />);
    await user.upload(await screen.findByLabelText("CSV file"), csvFile('email,note\na@x.com,"open\n'));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Row 2 opens a quote/);
  });

  it("shows a storage-full message and keeps the preview", async () => {
    const user = userEvent.setup();
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    vi.spyOn(browser.storage.local, "set").mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));
    await user.click(await screen.findByRole("button", { name: /^Import 4 contacts/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/storage for Striker is full/);
    expect(screen.getByRole("heading", { name: "Preview" })).toBeTruthy();
    expect(await loadLists()).toEqual([]);
  });

  it("lists, opens, selects and deletes lists", async () => {
    const user = userEvent.setup();
    const list = await saveNewList({
      name: "Berlin",
      fileName: "berlin.csv",
      contacts: [
        { email: "a@acme.com", emailRaw: "A@acme.com", fullName: "Ann", warnings: [], info: [], row: 2 },
        { email: "x@acme.com", emailRaw: "x@acme.com", warnings: ["no_name"], info: [], row: 3 },
      ],
      rejected: 0,
      sheet: new Map([["x@acme.com", { excluded: true as const }]]),
    });
    render(<ContactsApp />);
    expect(await screen.findByText("Not checked against your Sheet yet")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByText(/2 contacts · 1 selected for campaigns/)).toBeTruthy();
    expect(screen.getByText("On your do-not-contact list.")).toBeTruthy();
    expect((screen.getByLabelText("Use x@acme.com") as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByLabelText("Use A@acme.com"));
    expect(await screen.findByText(/0 selected/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(await screen.findByText(/1 selected/)).toBeTruthy(); // excluded stays out

    await user.click(screen.getByRole("button", { name: "All lists" }));
    await user.click(await screen.findByRole("button", { name: "Delete list" }));
    await user.click(screen.getByRole("button", { name: "Yes, delete" }));
    expect(await screen.findByText("No contacts yet.")).toBeTruthy();
    expect(await loadContacts(list.id)).toEqual([]);
  });

  it("says the Sheet wasn't checked when no sender is connected, and still imports", async () => {
    const user = userEvent.setup();
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/Connect your sender in Settings/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Import 4 contacts/ }));
    await screen.findByRole("heading", { name: "Imported" });
    expect((await loadLists())[0]!.sheetCheck).toEqual({ state: "never", checked: 0 });
  });

  it("checks the preview against the Sheet and imports flagged people unselected", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    const t = fakeTransport([
      {
        ok: true,
        data: {
          matches: [
            { email: "ann@acme.com", prior: "sent", at: "2026-12-01T10:00:00Z" },
            { email: "di@delta.net", excluded: true },
          ],
        },
      },
    ]);
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Checked against your Sheet: do-not-contact list and earlier emails.")).toBeTruthy();
    // Only the valid addresses go to the user's own sender.
    expect(t.calls.map((c) => c.body!.payload)).toEqual([{ emails: ["ann@acme.com", "bob@acme.com", "info@beta.io", "di@delta.net"] }]);
    expect(screen.getByText(/1 on your do-not-contact list · 1 already contacted/)).toBeTruthy();
    expect(screen.getByText("Already emailed on 1 Dec.")).toBeTruthy();
    expect(screen.getByText("On your do-not-contact list.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Import 4 contacts/ }));
    await screen.findByRole("heading", { name: "Imported" });

    const [list] = await loadLists();
    expect(list!.sheetCheck).toMatchObject({ state: "done", checked: 4 });
    expect((await loadContacts(list!.id)).map((c) => [c.email, c.selected])).toEqual([
      ["ann@acme.com", false],
      ["bob@acme.com", true],
      ["info@beta.io", true],
      ["di@delta.net", false],
    ]);
  });

  it("offers a retry when the check fails, and blocks nothing", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    fakeTransport([{ ok: false, error: "internal_error" }, { ok: true, data: { matches: [] } }]);
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/Couldn't check these contacts against your Sheet/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/sender hit an error/);
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/^Checked against your Sheet/)).toBeTruthy();
  });

  it("tells the user to update an older sender", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    fakeTransport([{ ok: false, error: "unknown_action" }]);
    await choose(user);
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/older than 1\.3\.0/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Import 4 contacts/ }));
    await screen.findByRole("heading", { name: "Imported" });
    expect((await loadLists())[0]!.sheetCheck.state).toBe("unsupported");
  });

  it("rechecks a stored list and unselects newly flagged people", async () => {
    const user = userEvent.setup();
    const c = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
    const list = await saveNewList({ name: "Berlin", fileName: "b.csv", contacts: [c("a@acme.com", 2), c("b@acme.com", 3)], rejected: 0 });
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: { matches: [{ email: "b@acme.com", prior: "queued" }] } }]);
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: "Open" }));
    await user.click(await screen.findByRole("button", { name: "Check against Sheet" }));
    expect(await screen.findByText("Already queued in your Sheet.")).toBeTruthy();
    expect(screen.getByText(/Checked against your Sheet on/)).toBeTruthy();
    expect((await loadContacts(list.id)).map((x) => [x.email, x.selected])).toEqual([
      ["a@acme.com", true],
      ["b@acme.com", false],
    ]);
  });

  it("adds someone to the do-not-contact list from the page", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: { value: "bob@acme.com", skipped: 1 } }]);
    render(<ContactsApp />);
    await user.type(await screen.findByLabelText("Email address or @domain"), "Bob@Acme.com{Enter}");
    expect(await screen.findByText("Added bob@acme.com. 1 queued email to them won't be sent.")).toBeTruthy();
    expect((screen.getByLabelText("Email address or @domain") as HTMLInputElement).value).toBe("");
  });

  it("imports name and mailto forms as their exact address, and labels personal addresses neutrally", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    const t = fakeTransport([{ ok: true, data: { matches: [] } }]);
    await choose(user, csvFile("Email,Name,Company\nAnn Lee <Ann@Acme.com>,,Acme\nmailto:Bob@Gmail.com,Bob Stone,Acme\n", "forms.csv"));
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText(/^2 ready · 0 with warnings · 0 rejected/)).toBeTruthy();
    expect(screen.getByText('Address taken from "Ann Lee <Ann@Acme.com>".')).toBeTruthy();
    expect(screen.getByText("Personal address.")).toBeTruthy();
    await screen.findByText(/^Checked against your Sheet/);
    // The Sheet check compares case-insensitively.
    expect(t.calls.at(-1)!.body!.payload).toEqual({ emails: ["ann@acme.com", "bob@gmail.com"] });
    await user.click(screen.getByRole("button", { name: /^Import 2 contacts/ }));
    await screen.findByRole("heading", { name: "Imported" });
    const [list] = await loadLists();
    expect((await loadContacts(list!.id)).map((c) => [c.emailRaw, c.fullName, c.emailCell])).toEqual([
      ["Ann@Acme.com", "Ann Lee", "Ann Lee <Ann@Acme.com>"],
      ["Bob@Gmail.com", "Bob Stone", "mailto:Bob@Gmail.com"],
    ]);
  });
});

