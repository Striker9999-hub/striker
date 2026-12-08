// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DropZone, formatBytes } from "@/components/DropZone";

describe("DropZone", () => {
  it("takes a file by browse, keyboard or drop, and shows the chosen file with Replace and Remove", async () => {
    const user = userEvent.setup();
    const onFile = vi.fn();
    const { rerender } = render(<DropZone label="CSV file" kind="CSV" accept=".csv" hint="CSV, up to 5 MB" onFile={onFile} />);
    expect(screen.getByText(/Drop your CSV here or/)).toBeTruthy();
    const f = new File(["a"], "a.csv");
    await user.upload(screen.getByLabelText("CSV file"), f);
    expect(onFile).toHaveBeenCalledWith(f);

    const target = screen.getByRole("button", { name: "CSV file: drop a file or browse" });
    const click = vi.spyOn(HTMLInputElement.prototype, "click");
    target.focus();
    await user.keyboard("{Enter}");
    expect(click).toHaveBeenCalled();

    fireEvent.dragOver(target);
    expect(target.parentElement!.className).toContain("over");
    const g = new File(["b"], "b.csv");
    fireEvent.drop(target, { dataTransfer: { files: [g] } });
    expect(onFile).toHaveBeenLastCalledWith(g);
    expect(target.parentElement!.className).not.toContain("over");

    const onRemove = vi.fn();
    rerender(<DropZone label="CSV file" kind="CSV" accept=".csv" hint="" chosen={{ name: "a.csv", size: 2048, detail: "3 rows" }} onFile={onFile} onRemove={onRemove} />);
    expect(screen.getByText("2 KB · 3 rows")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalled();
  });

  it("formats sizes", () => {
    expect([formatBytes(500), formatBytes(5 * 1024), formatBytes(2.5 * 1024 * 1024)]).toEqual(["500 B", "5 KB", "2.5 MB"]);
  });
});
