// @vitest-environment jsdom
/** 1.18.0: unknown locations in Recipients, planned send times, the Test mode switch. */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ConnectionSection } from "@/entrypoints/options/ConnectionSection";
import { useSenderConnection } from "@/hooks/useSenderConnection";
import { ContactsStep } from "@/screens/campaign/ContactsStep";
import { clampSendSettings } from "@/shared/limits";
import type { QueueItemView } from "@/shared/types";
import { connectSender } from "@/utils/connection";
import { loadAllContacts, saveNewList, setContactTimeZone } from "@/utils/contacts";
import { planSendTimes, plannedLabel } from "@/utils/plannedSends";
import { saveSendSettings } from "@/utils/settings";
import { CODE, fakeTransport, status } from "../utils/fakeSender";

beforeEach(() => {
  fakeBrowser.reset();
  fakeTransport([]);
});
afterEach(cleanup);

const contact = (email: string, over: Record<string, unknown> = {}) => ({ email, emailRaw: email, warnings: [], info: [], row: 2, ...over });

describe("Recipients: location unknown (1.18.0)", () => {
  it("says which hours an unknown or Remote contact gets, and one pick sets their zone", async () => {
    await saveSendSettings(clampSendSettings({ sendWindow: { fallbackTimeZone: "America/New_York" } }));
    await saveNewList({
      name: "Leads",
      fileName: "l.csv",
      rejected: 0,
      contacts: [
        contact("ann@acme.example", { firstName: "Ann", company: "Acme", timeZone: "Europe/Berlin", timeZoneSource: "location" }),
        contact("bo@beta.example", { firstName: "Bo", company: "Beta" }),
        contact("cy@gamma.example", { firstName: "Cy", company: "Gamma", location: "Remote", timeZoneIssue: { ok: false, reason: "remote", place: "Remote" } }),
      ],
    } as never);
    const user = userEvent.setup();
    render(<ContactsStep />);
    const list = await screen.findByRole("list", { name: "Recipients" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]!.textContent).not.toMatch(/unknown/);
    expect(rows[1]!.textContent).toContain("Location unknown: will be sent on New York hours");
    expect(rows[2]!.textContent).toContain("Remote: will be sent on New York hours");
    await user.selectOptions(within(rows[1]!).getByLabelText("Time zone for Bo"), "America/Los_Angeles");
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Recipients" })).getAllByRole("listitem")[1]!.textContent).not.toMatch(/unknown/));
    const bo = (await loadAllContacts()).find((x) => x.contact.email === "bo@beta.example")!.contact;
    expect(bo).toMatchObject({ timeZone: "America/Los_Angeles", timeZoneSource: "chosen" });
    expect(await setContactTimeZone(bo.id, "nope", "Europe/Paris")).toBe(false);
  });
});

describe("planned send times (1.18.0)", () => {
  const item = (id: string, zone: string): QueueItemView =>
    ({ id, campaignId: "c", batchId: "b", approvedAt: "", to: `${id}@x.example`, recipientTimeZone: zone, subject: "", status: "queued", statusReason: "", attempts: "0", scheduledAt: "", sentAt: "", updatedAt: "" }) as QueueItemView;

  it("plans each email inside its recipient's hours, in order, a gap apart", () => {
    // Monday 16 Nov 2026, 06:00 UTC = 14:00 in Singapore, 01:00 in New York.
    const now = new Date(Date.UTC(2026, 10, 16, 6, 0));
    const st = status({ sheetTimeZone: "Asia/Singapore", settings: clampSendSettings({ dailySends: 20, gapRangeMinutes: [5, 7] }), dailyCap: 20 });
    const plan = planSendTimes([item("ny", "America/New_York"), item("ber", "Europe/Berlin"), item("tok", "Asia/Tokyo")], st, now);
    const at = (id: string) => plan.get(id)!;
    const near = (id: string, iso: string) => {
      expect(at(id)).toBeGreaterThanOrEqual(Date.parse(iso));
      expect(at(id)).toBeLessThan(Date.parse(iso) + 6 * 60_000); // checked every 5 minutes while waiting
    };
    near("tok", "2026-11-16T06:00:00Z"); // 15:00 Tokyo: right away
    near("ber", "2026-11-16T08:00:00Z"); // 09:00 Berlin
    near("ny", "2026-11-16T14:00:00Z"); // 09:00 New York
  });

  it("shows the recipient's time and yours", () => {
    const at = Date.UTC(2026, 10, 17, 14, 0); // Tue 09:00 New York = Tue 22:00 Singapore
    expect(plannedLabel(at, "America/New_York", "Asia/Singapore")).toBe("Tue 09:00 New York · 22:00 your time");
    expect(plannedLabel(Date.UTC(2026, 10, 17, 17, 0), "America/New_York", "Asia/Singapore")).toBe("Tue 12:00 New York · Wed 01:00 your time");
    expect(plannedLabel(at, "Asia/Singapore", "Asia/Singapore")).toBe("Tue 22:00");
  });
});

describe("Test mode switch (1.18.0)", () => {
  function Section() {
    const conn = useSenderConnection();
    return conn.sender ? <ConnectionSection conn={conn} /> : null;
  }

  it("shows the Sheet next to it, asks first, then turns test mode off", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    const url = "https://docs.google.com/spreadsheets/d/1x/edit";
    const t = fakeTransport([
      { ok: true, data: status({ version: "1.18.0", sheetName: "Striker", sheetUrl: url }) },
      { ok: true, data: { devMode: false } },
      { ok: true, data: status({ version: "1.18.0", sheetName: "Striker", sheetUrl: url, devMode: false }) },
    ]);
    const user = userEvent.setup();
    render(<Section />);
    await user.click(await screen.findByRole("button", { name: "Your sender", expanded: false }));
    const sw = await screen.findByRole("switch", { name: "Test mode" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.closest(".test-mode")!.textContent).toContain("Sheet Striker");
    await user.click(sw);
    const dialog = screen.getByRole("dialog", { name: "Turn off test mode and send for real?" });
    expect(dialog.textContent).toContain("“Striker”");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(t.calls.map((c) => c.body!.action)).toEqual(["getStatus"]);
    await user.click(sw);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Send for real" }));
    await waitFor(() => expect(screen.getByRole("switch", { name: "Test mode" }).getAttribute("aria-checked")).toBe("false"));
    expect(t.calls[1]!.body).toMatchObject({ action: "setTestMode", payload: { on: false } });
  });

  it("an older sender gets Update sender instead of the switch", async () => {
    fakeTransport([{ ok: true, data: status() }]);
    await connectSender({ code: CODE });
    fakeTransport([{ ok: true, data: status({ version: "1.17.0" }) }]);
    render(<Section />);
    const row = await screen.findByRole("button", { name: "Your sender" });
    if (row.getAttribute("aria-expanded") === "false") await userEvent.click(row);
    expect(await screen.findByText(/The switch needs sender 1\.18\.0/)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});
