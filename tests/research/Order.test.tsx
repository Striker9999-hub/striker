// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { ResearchApp } from "@/entrypoints/research/ResearchApp";
import { saveNewList } from "@/utils/contacts";

const contact = (email: string, row: number, company: string) => ({ email, emailRaw: email, warnings: [], info: [], row, company });

beforeEach(async () => {
  fakeBrowser.reset();
  await saveNewList({
    name: "Leads",
    fileName: "leads.csv",
    rejected: 0,
    contacts: [contact("z@zed.example", 2, "Zed Labs"), contact("a@acme.example", 3, "Acme"), contact("m@mid.example", 4, "Mid"), contact("b@acme.example", 5, "Acme")],
  });
});
afterEach(cleanup);

const names = () => within(screen.getByRole("region", { name: "Companies" })).getAllByText(/.+/, { selector: "strong" }).map((e) => e.textContent);

describe("Research page order", () => {
  it("shows companies in CSV order by default, and by name on request", async () => {
    const user = userEvent.setup();
    render(<ResearchApp />);
    await screen.findByText("Zed Labs", { selector: "strong" });
    expect(names()).toEqual(["Zed Labs", "Acme", "Mid"]);
    expect((screen.getByLabelText("Order") as HTMLSelectElement).value).toBe("csv");
    await user.selectOptions(screen.getByLabelText("Order"), "name");
    expect(names()).toEqual(["Acme", "Mid", "Zed Labs"]);
  });
});
