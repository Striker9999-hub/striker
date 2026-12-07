// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";
import { loadAllContacts, saveNewList } from "@/utils/contacts";
import { contactPositions, orderItems } from "@/utils/listOrder";
import { groupCompanies } from "@/utils/researchDomains";

const items = [
  { name: "Zed", rank: 2, pos: 0 },
  { name: "acme", rank: 1, pos: 1 },
  { name: "Mid", rank: 1, pos: 2 },
];
const keys = { name: (i: (typeof items)[number]) => i.name, status: (i: (typeof items)[number]) => i.rank, position: (i: (typeof items)[number]) => i.pos };

describe("orderItems", () => {
  it("CSV order by position; name ignoring case; status, ties in CSV order", () => {
    expect(orderItems([...items].reverse(), "csv", keys).map((i) => i.name)).toEqual(["Zed", "acme", "Mid"]);
    expect(orderItems(items, "name", keys).map((i) => i.name)).toEqual(["acme", "Mid", "Zed"]);
    expect(orderItems(items, "status", keys).map((i) => i.name)).toEqual(["acme", "Mid", "Zed"]);
  });
  it("without positions, CSV order is the input order", () => {
    expect(orderItems(items, "csv", { name: keys.name, status: keys.status }).map((i) => i.name)).toEqual(["Zed", "acme", "Mid"]);
  });
});

describe("contacts in CSV order", () => {
  beforeEach(() => fakeBrowser.reset());
  const contact = (email: string, row: number, company: string) => ({ email, emailRaw: email, warnings: [], info: [], row, company });

  it("lists in import order, then row order; a company sits at its first contact", async () => {
    await saveNewList({ name: "A", fileName: "a.csv", rejected: 0, contacts: [contact("z@zed.example", 3, "Zed"), contact("a@acme.example", 2, "Acme"), contact("b@acme.example", 5, "Acme")] });
    await saveNewList({ name: "B", fileName: "b.csv", rejected: 0, contacts: [contact("m@mid.example", 2, "Mid")] });
    const all = await loadAllContacts();
    expect(all.map((x) => x.contact.email)).toEqual(["a@acme.example", "z@zed.example", "b@acme.example", "m@mid.example"]);
    expect([...contactPositions(all).values()]).toEqual([0, 1, 2, 3]);
    const g = groupCompanies(all.map((x) => ({ listId: x.list.id, id: x.contact.id, email: x.contact.email, company: x.contact.company })));
    expect(g.map((c) => [c.name, c.contacts.length])).toEqual([
      ["Acme", 2],
      ["Zed", 1],
      ["Mid", 1],
    ]);
  });
});
