// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { dialogOpen, useConfirm } from "@/components/Dialog";

afterEach(cleanup);

function Asker() {
  const [ask, dialog] = useConfirm();
  const [answer, setAnswer] = useState("none");
  return (
    <div>
      <button type="button" onClick={async () => setAnswer(String(await ask({ title: "Delete it?", body: "It can't be undone.", confirmLabel: "Delete 1 item", danger: true })))}>
        Open
      </button>
      <p>Answer: {answer}</p>
      {dialog}
    </div>
  );
}

describe("the shared Dialog (design system)", () => {
  it("makes the page behind inert, starts on Cancel, and gives focus back on close", async () => {
    const user = userEvent.setup();
    const { container } = render(<Asker />);
    const open = screen.getByRole("button", { name: "Open" });
    await user.click(open);
    const dialog = screen.getByRole("dialog", { name: "Delete it?" });
    expect(dialogOpen()).toBe(true);
    expect(container.hasAttribute("inert")).toBe(true);
    expect(dialog.closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(within(dialog).getByRole("button", { name: "Delete 1 item" }).className).toContain("danger");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Answer: false")).toBeTruthy();
    expect(container.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(open);
  });

  it("resolves true only on the confirm button; Escape cancels", async () => {
    const user = userEvent.setup();
    render(<Asker />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Answer: false")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(screen.getByRole("button", { name: "Delete 1 item" }));
    expect(screen.getByText("Answer: true")).toBeTruthy();
    expect(dialogOpen()).toBe(false);
  });
});
