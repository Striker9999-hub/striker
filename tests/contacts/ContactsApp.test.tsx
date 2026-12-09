// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ContactsApp } from "@/entrypoints/contacts/ContactsApp";
import { connectSender } from "@/utils/connection";
import { loadContacts, loadLists, saveNewList } from "@/utils/contacts";
import { appUrl, ROUTES } from "@/utils/appNav";
import { loadCurrentBatch, newBatch, saveBatch, setCurrentBatch } from "@/utils/draftStore";
import { CODE, fakeTransport } from "../utils/fakeSender";
import { suggestMapping } from "@/utils/columnSuggest";

vi.mock("@/utils/columnSuggest", () => ({ suggestMapping: vi.fn(async () => ({ ok: false, message: "Couldn't get a suggestion from the AI: match the columns yourself." })) }));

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
    expect(screen.getByText(/found from the values/)).toBeTruthy();
    expect((screen.getByLabelText("Field for column Name") as HTMLSelectElement).value).toBe("fullName");
    expect((screen.getByLabelText("Field for column Phone") as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText("List name") as HTMLInputElement).value).toBe("Fintech CTOs");
    expect(screen.getByText(/doesn't split them/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/^4 ready · 1 need a fix/)).toBeTruthy();
    expect(screen.getAllByText('"not-an-email" isn\'t a valid email format.').length).toBeGreaterThan(0);
    expect(screen.getByText("Shared mailbox, not a person.")).toBeTruthy();
    expect(screen.getAllByText("2 contacts at acme.com.")).toHaveLength(2);

    expect(within(screen.getByRole("list", { name: "Rows that need a fix" })).getAllByRole("listitem")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /^Next: Import 4/ }));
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

  it("leads from the import result to a new campaign with only this list ticked, on Prepare", async () => {
    const other = await saveNewList({ name: "Older", fileName: "o.csv", contacts: [{ email: "old@x.co", emailRaw: "old@x.co", warnings: [], info: [], row: 2 }], rejected: 0 });
    const open = vi.spyOn(browser.tabs, "create");
    const user = userEvent.setup();
    await choose(user);
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    await user.click(await screen.findByRole("button", { name: /^Next: Import 4/ }));
    const card = (await screen.findByRole("heading", { name: "Done" })).closest("section")!;
    const start = within(card).getByRole("button", { name: "Start a campaign with this list" });
    // One primary button: the next step. The others are secondary.
    expect(card.querySelectorAll("button.primary, button.accent")).toHaveLength(1);
    expect(start.className).toBe("primary");
    expect(within(card).getByRole("button", { name: "Open the list" }).className).toBe("");
    expect(within(card).getByRole("button", { name: "All lists" }).className).toBe("");

    await user.click(start);
    expect(open).toHaveBeenCalledWith({ url: appUrl(ROUTES.current("write")) });
    const list = (await loadLists()).find((l) => l.name === "Fintech CTOs")!;
    expect((await loadContacts(list.id)).every((c) => c.selected)).toBe(true);
    // The other list is left out of this campaign; its ticks stay saved for later.
    expect((await loadContacts(other.id)).map((c) => c.selected)).toEqual([true]);
    expect((await loadLists()).find((l) => l.id === other.id)?.leftOut).toBe(true);
  });

  it("offers Start a campaign on a list's own page, or the campaign already in preparation", async () => {
    const c = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
    await saveNewList({ name: "Berlin", fileName: "b.csv", contacts: [c("a@acme.com", 2)], rejected: 0 });
    const user = userEvent.setup();
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: /^Berlin/ }));
    const page = (await screen.findByRole("heading", { name: "Berlin" })).closest("section")!;
    expect(await within(page).findByRole("button", { name: "Start a campaign with this list" })).toBeTruthy();
    expect(page.querySelectorAll("button.primary, button.accent")).toHaveLength(1);
    cleanup();

    const batch = newBatch([], null);
    await saveBatch(batch);
    await setCurrentBatch(batch.id);
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: /^Berlin/ }));
    expect(await screen.findByRole("button", { name: "Open the campaign in preparation" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Start a campaign with this list" })).toBeNull();
  });

  it("finds ready-made emails, keeps the signature option, and starts the campaign on Review", async () => {
    const open = vi.spyOn(browser.tabs, "create");
    const user = userEvent.setup();
    const text = ["Email,First name,Company,Subject,Body", 'ann@acme.com,Ann,Acme,Hi from me,"Hi {first_name},', "", "Short note.", "", 'Best,"', "bo@beta.io,Bo,Beta,Hello Beta,\"Hi Bo,\n\nAnother.\n\nThanks,\""].join("\n");
    await choose(user, csvFile(text, "ready.csv"));
    // Match columns shows the first email as it will be sent; the signature option is next to it.
    expect(within(screen.getByLabelText("First email")).getByText(/Short note\./)).toBeTruthy();
    await user.click(screen.getByLabelText("My bodies already include my signature"));
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    const note = await screen.findByRole("note", { name: "Ready-made emails" });
    expect(within(note).getByText("2 ready-made emails found")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Import 2/ }));
    const card = (await screen.findByRole("heading", { name: "Done" })).closest("section")!;
    await user.click(within(card).getByRole("button", { name: "Start a campaign with this list" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith({ url: appUrl(ROUTES.current("review")) }));
    const [list] = await loadLists();
    expect(list!.readyMade).toEqual({ count: 2, ownSignature: true });
    const batch = await loadCurrentBatch();
    expect(batch!.drafts.map((d) => [d.subject, d.text, d.templateReason])).toEqual([
      ["Hi from me", "Hi Ann,\n\nShort note.\n\nBest,", "ready"],
      ["Hello Beta", "Hi Bo,\n\nAnother.\n\nThanks,", "ready"],
    ]);
  });

  it("asks the AI when the columns aren't clear, and shows its suggestion to confirm", async () => {
    vi.mocked(suggestMapping).mockResolvedValueOnce({ ok: true, mapping: { email: 0, firstName: 1, subject: 2, body: 3, keep: [4] } });
    const user = userEvent.setup();
    const text = ["Who,Called,Heading,Words,Phone", 'ann@acme.com,Ann,Hello there,"Hi Ann,', "", "I saw your launch and wanted to ask a question about it.", "", 'Best,",555'].join("\n");
    await choose(user, csvFile(text, "odd.csv"));
    expect(await screen.findByRole("note", { name: "AI suggestion" })).toBeTruthy();
    expect((screen.getByLabelText("Field for column Heading") as HTMLSelectElement).value).toBe("subject");
    expect((screen.getByLabelText("Field for column Phone") as HTMLSelectElement).value).toBe("keep");
    expect(within(screen.getByLabelText("First email")).getByText(/I saw your launch/)).toBeTruthy();
    expect(vi.mocked(suggestMapping)).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    await user.click(await screen.findByRole("button", { name: /^Next: Import 1/ }));
    const [list] = await loadLists();
    expect((await loadContacts(list!.id))[0]).toMatchObject({ extra: [["Phone", "555"]], ready: { subject: "Hello there" } });
  });

  it("offers both download templates on the drop zone", async () => {
    render(<ContactsApp />);
    const contacts = await screen.findByRole("link", { name: "Contacts only" });
    expect(contacts.getAttribute("href")).toBe("/contacts-template.csv");
    expect(screen.getByRole("link", { name: "Ready-made emails" }).getAttribute("href")).toBe("/ready-emails-template.csv");
  });

  it("offers the rejected rows as a CSV download", async () => {
    const user = userEvent.setup();
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), "blob:rejected"));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await choose(user);
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    await user.click(await screen.findByRole("button", { name: /^Next: Import 4/ }));
    await user.click(await screen.findByRole("button", { name: "Download rejected rows (CSV)" }));
    expect(click).toHaveBeenCalledOnce();
    const text = await created[0]!.text();
    expect(text).toContain("row,Name,Reach at,Organisation,Phone,reason");
    expect(text).toContain("4,Cy,not-an-email,Gamma,PHONE-CY");
  });

  it("requires an Email column before previewing, and remembers the mapping for the same headers", async () => {
    const user = userEvent.setup();
    await choose(user, csvFile("Who,Where\nAnn,Acme\n"));
    expect(screen.getByText("Choose the column with email addresses.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(screen.queryByRole("heading", { name: "Check" })).toBeNull();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    cleanup();

    // Re-map by hand once; the next file with the same headers reuses it.
    await choose(user, csvFile("Who,Where,Contact Info\nAnn,Acme,ann@acme.com\n", "a.csv"));
    await user.selectOptions(screen.getByLabelText("Field for column Where"), "company");
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    await user.click(await screen.findByRole("button", { name: /^Next: Import 1/ }));
    await screen.findByRole("heading", { name: "Done" });
    cleanup();
    await choose(user, csvFile("who,WHERE,contact info\nBob,Beta,bob@beta.io\n", "b.csv"));
    expect((screen.getByLabelText("Field for column WHERE") as HTMLSelectElement).value).toBe("company");
  });

  it("fixes a bad email and a missing first name right in the Check step", async () => {
    const user = userEvent.setup();
    await choose(user, csvFile("Email,First name,Company\nnot-an-email,Ann,Acme\nbob@beta.io,,Beta\n", "fix.csv"));
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/^1 ready · 2 need a fix/)).toBeTruthy();
    const email = screen.getByLabelText("Email for row 2");
    await user.clear(email);
    await user.type(email, "ann@acme.com{Enter}");
    await user.type(await screen.findByLabelText("First name for row 3"), "Bob{Enter}");
    expect(await screen.findByText("Everything looks right: import when you're ready.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Import 2/ }));
    await screen.findByRole("heading", { name: "Done" });
    const [list] = await loadLists();
    expect((await loadContacts(list!.id)).map((c) => [c.email, c.firstName])).toEqual([
      ["ann@acme.com", "Ann"],
      ["bob@beta.io", "Bob"],
    ]);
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
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    vi.spyOn(browser.storage.local, "set").mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));
    await user.click(await screen.findByRole("button", { name: /^Next: Import 4/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/storage for Striker is full/);
    expect(screen.getByRole("heading", { name: "Check" })).toBeTruthy();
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
    // A full-width row: avatar, name, "N contacts · date"; the row itself opens the list.
    const row = (await screen.findByRole("button", { name: /^Berlin/ })).closest("li")!;
    expect(row.textContent).toMatch(/Berlin2 contacts · \d+ \w+/);
    expect(within(row).queryByRole("button", { name: "Open" })).toBeNull();
    await user.click(row);
    expect(await screen.findByText(/2 contacts · 1 selected for campaigns/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Berlin/ }).closest("li")!.className).toContain("is-selected");
    expect(screen.getByText("Do not contact").className).toBe("chip red");
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Use", "Email", "First name", "Last name", "Company", "Job title", "Time zone", "Status", "Notes"]);
    expect((screen.getByLabelText("Use x@acme.com") as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByLabelText("Use A@acme.com"));
    expect(await screen.findByText(/0 selected/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(await screen.findByText(/1 selected/)).toBeTruthy(); // excluded stays out

    await user.click(screen.getByRole("button", { name: "Actions for Berlin" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete list" }));
    const dialog = screen.getByRole("dialog", { name: 'Delete "Berlin"?' });
    expect(dialog.textContent).toContain("Your Sheet's do-not-contact and already-contacted records don't change.");
    await user.click(within(dialog).getByRole("checkbox", { name: "Also remove contacts that aren't in any other list" }));
    await user.click(within(dialog).getByRole("button", { name: "Delete list" }));
    expect(await screen.findByText("No contacts yet.")).toBeTruthy();
    expect(await loadContacts(list.id)).toEqual([]);
  });

  it("shows an empty state, then the lists; the only Start a campaign is the open list's", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<ContactsApp />);
    expect(await screen.findByText("Import a CSV to start.")).toBeTruthy();
    unmount();
    await saveNewList({ name: "Fintech CTOs", fileName: "f.csv", contacts: [{ email: "ann@acme.com", emailRaw: "ann@acme.com", warnings: [], info: [], row: 2 }], rejected: 0 });
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: /^Fintech CTOs/ }));
    expect(await screen.findByRole("button", { name: "Start a campaign with this list" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Start a campaign/ })).toHaveLength(1);
  });

  it("renames and exports a list from its ⋯ menu", async () => {
    const user = userEvent.setup();
    const created: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (created.push(b), "blob:list"));
    await saveNewList({ name: "Fintech", fileName: "f.csv", contacts: [{ email: "ann@acme.com", emailRaw: "ann@acme.com", firstName: "Ann", lastName: "Lee", warnings: [], info: [], row: 2 }], rejected: 0 });
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: "Actions for Fintech" }));
    await user.click(screen.getByRole("menuitem", { name: "Rename" }));
    const name = within(screen.getByRole("dialog", { name: "Rename list" })).getByLabelText("List name");
    await user.clear(name);
    await user.type(name, "Fintech CTOs");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("button", { name: /^Fintech CTOs/ })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Actions for Fintech CTOs" }));
    await user.click(screen.getByRole("menuitem", { name: "Export CSV" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(await created[0]!.text()).toContain("Email,First name,Last name,Company,Job title,Location,Time zone\r\nann@acme.com,Ann,Lee,,,,");
  });

  it("says the Sheet wasn't checked when no sender is connected, and still imports", async () => {
    const user = userEvent.setup();
    await choose(user);
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/Connect your sender in Settings/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Import 4/ }));
    await screen.findByRole("heading", { name: "Done" });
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
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText("Checked against your Sheet: do-not-contact list and earlier emails.")).toBeTruthy();
    // Only the valid addresses go to the user's own sender.
    expect(t.calls.map((c) => c.body!.payload)).toEqual([{ emails: ["ann@acme.com", "bob@acme.com", "info@beta.io", "di@delta.net"] }]);
    expect(screen.getByText(/1 on your do-not-contact list · 1 already contacted/)).toBeTruthy();
    expect(screen.getByText("Already emailed on 1 Dec.")).toBeTruthy();
    expect(screen.getByText("On your do-not-contact list.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Import 4/ }));
    await screen.findByRole("heading", { name: "Done" });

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
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/Couldn't check these contacts against your Sheet/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/Something went wrong in your sender/);
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/^Checked against your Sheet/)).toBeTruthy();
  });

  it("tells the user to update an older sender", async () => {
    const user = userEvent.setup();
    await connectSender({ code: CODE });
    fakeTransport([{ ok: false, error: "unknown_action" }]);
    await choose(user);
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/older than 1\.3\.0/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Import 4/ }));
    await screen.findByRole("heading", { name: "Done" });
    expect((await loadLists())[0]!.sheetCheck.state).toBe("unsupported");
  });

  it("rechecks a stored list and unselects newly flagged people", async () => {
    const user = userEvent.setup();
    const c = (email: string, row: number) => ({ email, emailRaw: email, warnings: [], info: [], row });
    const list = await saveNewList({ name: "Berlin", fileName: "b.csv", contacts: [c("a@acme.com", 2), c("b@acme.com", 3)], rejected: 0 });
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: { matches: [{ email: "b@acme.com", prior: "queued" }] } }]);
    render(<ContactsApp />);
    await user.click(await screen.findByRole("button", { name: /^Berlin/ }));
    expect(screen.getByRole("button", { name: "About Check against Sheet" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Check against Sheet" }));
    expect(await screen.findByText("Queued")).toBeTruthy();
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
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText(/^2 ready/)).toBeTruthy();
    expect(screen.getByText('Address taken from "Ann Lee <Ann@Acme.com>".')).toBeTruthy();
    expect(screen.getByText("Personal address.")).toBeTruthy();
    await screen.findByText(/^Checked against your Sheet/);
    // The Sheet check compares case-insensitively.
    expect(t.calls.at(-1)!.body!.payload).toEqual({ emails: ["ann@acme.com", "bob@gmail.com"] });
    await user.click(screen.getByRole("button", { name: /^Next: Import 2/ }));
    await screen.findByRole("heading", { name: "Done" });
    const [list] = await loadLists();
    expect((await loadContacts(list!.id)).map((c) => [c.emailRaw, c.fullName, c.emailCell])).toEqual([
      ["Ann@Acme.com", "Ann Lee", "Ann Lee <Ann@Acme.com>"],
      ["Bob@Gmail.com", "Bob Stone", "mailto:Bob@Gmail.com"],
    ]);
  });

  it("shows each contact's time zone, its source and the local window, and stores the list default", async () => {
    const user = userEvent.setup();
    await choose(
      user,
      csvFile(
        [
          "Name,Email,Company,Location",
          "Ann,ann@acme.de,Acme,\"Berlin, Germany\"",
          "Bob,bob@beta.com,Beta,\"Austin, TX\"",
          "Cy,cy@gamma.com,Gamma,Texas",
          "Di,di@delta.com,Delta,",
          "Ed,ed@epsilon.es,Epsilon,Spain",
        ].join("\n"),
        "ceos.csv",
      ),
    );
    expect((screen.getByLabelText("Field for column Location") as HTMLSelectElement).value).toBe("location");
    const picker = screen.getByLabelText("Default time zone for this list");
    await user.type(picker, "Mars/Olympus");
    expect(screen.getByText("Choose a time zone from the list, like Europe/Berlin.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(screen.queryByRole("heading", { name: "Check" })).toBeNull();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    await user.clear(picker);
    await user.type(picker, "America/New_York");
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));

    expect(await screen.findByText("Mon–Fri 09:00–17:00 Berlin")).toBeTruthy();
    expect(screen.getByText("Mon–Fri 09:00–17:00 Chicago")).toBeTruthy();
    expect(screen.getAllByText("from the location")).toHaveLength(2);
    expect(screen.getAllByText("list default")).toHaveLength(2);
    // A multi-zone country alone: its main zone, labelled (FR03).
    expect(screen.getByText("Spain's main time zone — add a city to be exact")).toBeTruthy();
    expect(screen.getByText("Mon–Fri 09:00–17:00 Madrid")).toBeTruthy();
    expect(screen.getByText(/^Time zones: 3 from their own columns · 2 on the list default \(New York\) · 1 with a location/)).toBeTruthy();
    expect(screen.getByText(/"Texas" spans more than one time zone/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /^Next: Import 5/ }));
    await screen.findByRole("heading", { name: "Done" });
    const [list] = await loadLists();
    expect(list!.defaultTimeZone).toBe("America/New_York");
    expect((await loadContacts(list!.id)).map((c) => [c.email, c.timeZone, c.timeZoneSource])).toEqual([
      ["ann@acme.de", "Europe/Berlin", "location"],
      ["bob@beta.com", "America/Chicago", "location"],
      ["cy@gamma.com", "America/New_York", "list_default"],
      ["di@delta.com", "America/New_York", "list_default"],
      ["ed@epsilon.es", "Europe/Madrid", "country_main"],
    ]);
  });

  it("names the Sheet fallback when no list default is chosen", async () => {
    const user = userEvent.setup();
    await choose(user, csvFile("Email,Name,Company\nann@acme.com,Ann,Acme\n", "plain.csv"));
    await user.click(screen.getByRole("button", { name: /^Next: Check/ }));
    expect(await screen.findByText("Sheet fallback")).toBeTruthy();
    expect(screen.getByText(/on the Sheet fallback \(the Sheet's time zone\)/)).toBeTruthy();
  });
});

