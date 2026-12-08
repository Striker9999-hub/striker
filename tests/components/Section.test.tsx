// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Section } from "@/components/Section";

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  location.hash = "";
});

const toggle = (name: string) => screen.getByRole("button", { name });
const isHidden = (text: string) => screen.getByText(text).closest("[hidden]") !== null;

function Page({ count = 2, done = [] as number[] }: { count?: number; done?: number[] }) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Section key={i} id={`s${i}`} title={`Section ${i}`} done={done.includes(i)} summary={`summary ${i}`}>
          <p>Body {i}</p>
        </Section>
      ))}
    </>
  );
}

describe("Section (collapse rules)", () => {
  it("toggles from its title line with a chevron and aria-expanded, by click, Enter and Space", async () => {
    const user = userEvent.setup();
    render(<Page count={1} />);
    const button = toggle("Section 0");
    expect(screen.getByRole("heading", { level: 2, name: "Section 0" })).toBeTruthy();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.textContent).toBe("▾Section 0");
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(isHidden("Body 0")).toBe(true);
    button.focus();
    await user.keyboard("{Enter}");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard(" ");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a finished section as one line with ✓, its summary and Edit", async () => {
    const user = userEvent.setup();
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 0").getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("summary 0")).toBeNull();
    expect(toggle("Section 1").textContent).toBe("✓Section 1");
    expect(screen.getByText("summary 1")).toBeTruthy();
    expect(isHidden("Body 1")).toBe(true);
    await user.click(toggle("Edit Section 1"));
    expect(isHidden("Body 1")).toBe(false);
    expect(screen.queryByRole("button", { name: "Edit Section 1" })).toBeNull();
  });

  it("remembers nothing between visits", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Page count={2} done={[1]} />);
    await user.click(toggle("Section 0"));
    await user.click(toggle("Edit Section 1"));
    unmount();
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 0").getAttribute("aria-expanded")).toBe("true");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("false");
    expect(localStorage.length).toBe(0);
  });

  it("opens when a link points at it", () => {
    location.hash = "#/settings/s1";
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("true");
  });
});
