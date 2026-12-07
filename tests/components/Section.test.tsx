// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExpandCollapseAll, Section, SectionGroup } from "@/components/Section";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  location.hash = "";
});

const toggle = (name: string) => screen.getByRole("button", { name });
const isHidden = (text: string) => screen.getByText(text).closest("[hidden]") !== null;

function Page({ count = 4, done = [] as number[] }: { count?: number; done?: number[] }) {
  return (
    <SectionGroup name="test">
      <ExpandCollapseAll />
      {Array.from({ length: count }, (_, i) => (
        <Section key={i} id={`s${i}`} title={`Section ${i}`} done={done.includes(i)}>
          <p>Body {i}</p>
        </Section>
      ))}
    </SectionGroup>
  );
}

describe("Section", () => {
  it("toggles from its title line with a chevron and aria-expanded, by click, Enter and Space", async () => {
    const user = userEvent.setup();
    render(<Page count={1} />);
    const button = toggle("Section 0");
    expect(screen.getByRole("heading", { level: 2, name: "Section 0" })).toBeTruthy(); // the chevron isn't in the name
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.textContent).toBe("▾Section 0");
    expect(document.getElementById(button.getAttribute("aria-controls")!)?.textContent).toBe("Body 0");
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.textContent).toBe("▸Section 0");
    expect(isHidden("Body 0")).toBe(true);
    button.focus();
    await user.keyboard("{Enter}");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard(" ");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("starts finished sections closed, and any section can be opened or closed", async () => {
    const user = userEvent.setup();
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 0").getAttribute("aria-expanded")).toBe("true");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle("Section 1"));
    expect(isHidden("Body 1")).toBe(false);
    await user.click(toggle("Section 0"));
    expect(isHidden("Body 0")).toBe(true);
  });

  it("remembers the choice per page", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Page count={2} done={[1]} />);
    await user.click(toggle("Section 0"));
    await user.click(toggle("Section 1"));
    unmount();
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 0").getAttribute("aria-expanded")).toBe("false");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("true");
  });

  it("opens when a link points at it", () => {
    location.hash = "#/profile/s1";
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("Expand all / Collapse all", () => {
  it("shows on pages with 4 or more sections and opens or closes them all", async () => {
    const user = userEvent.setup();
    render(<Page count={4} done={[0, 2]} />);
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    for (let i = 0; i < 4; i++) expect(toggle(`Section ${i}`).getAttribute("aria-expanded")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    for (let i = 0; i < 4; i++) expect(toggle(`Section ${i}`).getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle("Section 3")); // still toggles one by one afterwards
    expect(toggle("Section 3").getAttribute("aria-expanded")).toBe("true");
  });

  it("is hidden on shorter pages", () => {
    render(<Page count={3} />);
    expect(screen.queryByRole("button", { name: "Expand all" })).toBeNull();
  });
});
