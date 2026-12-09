// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useState } from "react";
import { Section, SectionScope } from "@/components/Section";
import { useDirty } from "@/hooks/useUnsaved";
import { hasUnsaved } from "@/utils/unsaved";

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

  it("shows a finished section as one clickable line with ✓ and its summary, no Edit button", async () => {
    const user = userEvent.setup();
    render(<Page count={2} done={[1]} />);
    expect(toggle("Section 0").getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("summary 0")).toBeNull();
    expect(toggle("Section 1").textContent).toBe("✓Section 1");
    expect(screen.queryByRole("button", { name: /Edit/ })).toBeNull();
    const row = toggle("Section 1").closest(".section-head")!;
    expect(row.classList.contains("section-row")).toBe(true);
    expect(row.textContent).toContain("summary 1");
    expect(isHidden("Body 1")).toBe(true);
    await user.click(toggle("Section 1"));
    expect(isHidden("Body 1")).toBe(false);
  });

  it("opens a collapsed row from the keyboard (Enter or Space)", async () => {
    const user = userEvent.setup();
    render(<Page count={2} done={[1]} />);
    toggle("Section 1").focus();
    await user.keyboard("{Enter}");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Escape}");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("false");
    toggle("Section 1").focus();
    await user.keyboard(" ");
    expect(toggle("Section 1").getAttribute("aria-expanded")).toBe("true");
  });

  it("remembers nothing between visits", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Page count={2} done={[1]} />);
    await user.click(toggle("Section 0"));
    await user.click(toggle("Section 1"));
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

/** A finished section with one field and Save, like the settings sections. */
function Editor({ fail = false }: { fail?: boolean }) {
  const [saved, setSaved] = useState("Ann");
  const [value, setValue] = useState(saved);
  const [error, setError] = useState("");
  const [, markSaved] = useDirty(value);
  return (
    <Section title="Name" done summary={saved}>
      <label>
        Name <input value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      <button
        type="button"
        onClick={() => {
          if (fail) return setError("Couldn't save.");
          setSaved(value);
          markSaved();
        }}
      >
        Save
      </button>
      {error && <p role="alert">{error}</p>}
    </Section>
  );
}

describe("Section editing (Save collapses, Cancel asks)", () => {
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(toggle("Name"));
    return screen.getByLabelText("Name") as HTMLInputElement;
  };

  it("collapses after a successful save, with the new summary", async () => {
    const user = userEvent.setup();
    render(
      <SectionScope>
        <Editor />
      </SectionScope>,
    );
    const input = await open(user);
    await user.clear(input);
    await user.type(input, "Bo");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toggle("Name").getAttribute("aria-expanded")).toBe("false"));
    expect(toggle("Name").closest(".section-head")!.textContent).toContain("Bo");
  });

  it("stays open with the error when saving fails", async () => {
    const user = userEvent.setup();
    render(
      <SectionScope>
        <Editor fail />
      </SectionScope>,
    );
    await open(user);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't save.");
    expect(toggle("Name").getAttribute("aria-expanded")).toBe("true");
  });

  it("Cancel or Escape closes without saving; with changes it asks first and puts the saved value back", async () => {
    const user = userEvent.setup();
    render(
      <SectionScope>
        <Editor />
      </SectionScope>,
    );
    // No changes: Cancel just closes.
    await open(user);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(toggle("Name").getAttribute("aria-expanded")).toBe("false");

    // Changes: Escape asks; Keep editing stays.
    let input = await open(user);
    await user.type(input, "x");
    expect(hasUnsaved()).toBe(true);
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Keep editing" }));
    expect(toggle("Name").getAttribute("aria-expanded")).toBe("true");
    expect(input.value).toBe("Annx");

    // Discard: closed, and the saved value is back.
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(toggle("Name").getAttribute("aria-expanded")).toBe("false"));
    expect(hasUnsaved()).toBe(false);
    input = await open(user);
    expect(input.value).toBe("Ann");
  });
});
