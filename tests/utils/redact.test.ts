import { describe, expect, it } from "vitest";
import { removeContactDetails } from "@/utils/redact";

const run = (text: string) => removeContactDetails(text);

describe("removeContactDetails", () => {
  it("removes emails, phones and street addresses from a header block", () => {
    const r = run("Jane Doe\njane.doe@gmail.com | +44 20 7946 0958 | linkedin.com/in/janedoe\n12 Baker Street, London NW1 6XE");
    expect(r.text).toBe("Jane Doe\n[removed] | [removed] | linkedin.com/in/janedoe\n[removed]");
    expect(r.removed).toEqual([
      { kind: "email", value: "jane.doe@gmail.com" },
      { kind: "address", value: "12 Baker Street, London NW1 6XE" },
      { kind: "phone", value: "+44 20 7946 0958" },
    ]);
  });

  it.each([
    ["Phone: (555) 123-4567", "phone", "(555) 123-4567"],
    ["Mobile +1-555-123-4567", "phone", "+1-555-123-4567"],
    ["Tel. 030/1234567", "phone", "030/1234567"],
    ["+49 151 23456789", "phone", "+49 151 23456789"],
    ["Email: mailto:j@x.io", "email", "j@x.io"],
    ["Hauptstraße 5, 10115 Berlin", "address", "Hauptstraße 5, 10115 Berlin"],
    ["Rue de la Paix 12, 75002 Paris", "address", "Rue de la Paix 12, 75002 Paris"],
    ["221B Baker St., London", "address", "221B Baker St., London"],
    ["Address: Flat 2, 10 Downing St, London", "address", "Address: Flat 2, 10 Downing St, London"],
    ["Date of birth: 03.05.1990", "birth_date", "Date of birth: 03.05.1990"],
    ["Born 3 May 1990 in Berlin", "birth_date", "Born 3 May 1990"],
    ["DOB: May 3, 1990", "birth_date", "DOB: May 3, 1990"],
    ["Geburtsdatum: 1990-05-03", "birth_date", "Geburtsdatum: 1990-05-03"],
  ])("%s → %s", (text, kind, value) => {
    expect(run(text).removed).toEqual([{ kind, value }]);
  });

  it.each([
    "Senior Engineer, Acme (2019 - 2023)",
    "Jan 2019 – Mar 2023",
    "01.02.2020 to 2021-03-31",
    "Grew revenue 40% to $1,200,000",
    "3 Way handshake; ID 12345678",
    "Managed 1500 users across 20 sites 2015-2017",
    "Berlin, Germany · github.com/jane · https://jane.dev/work/2021",
    "ISBN 978-3-16-148410-0",
    "Born leader with 10 years of experience",
  ])("keeps %j", (text) => {
    expect(run(text)).toEqual({ text, removed: [] });
  });

  it("lists each removed value once", () => {
    expect(run("a@b.co and a@b.co").removed).toEqual([{ kind: "email", value: "a@b.co" }]);
  });
});
