/**
 * Unsaved edits on the open page (UI polish §5). Editors register while
 * their fields differ from what's saved; leaving the page (a link, the menu,
 * Back/Forward, closing the tab) asks first while any are registered.
 */
const open = new Set<symbol>();

export function setUnsaved(key: symbol, on: boolean): void {
  if (on) open.add(key);
  else open.delete(key);
}

export function hasUnsaved(): boolean {
  return open.size > 0;
}

/** After the user chose to leave: the page is going away, so nothing is pending. */
export function clearUnsaved(): void {
  open.clear();
}

export const LEAVE_QUESTION = {
  title: "Leave without saving?",
  body: "You have changes on this page that aren't saved yet.",
  confirmLabel: "Leave without saving",
  cancelLabel: "Stay",
  danger: true,
} as const;
