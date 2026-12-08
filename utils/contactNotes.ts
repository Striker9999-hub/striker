/**
 * Short notes per contact for the Replies page (UI polish §4). They stay in
 * this browser only (chrome.storage.local), keyed by the normalised address.
 */
export const CONTACT_NOTES_KEY = "contactNotes";
export const NOTE_MAX = 280;

export type ContactNotes = Record<string, { text: string; at: string }>;

const norm = (to: string) => to.trim().toLowerCase();

export async function loadContactNotes(): Promise<ContactNotes> {
  const got = await browser.storage.local.get(CONTACT_NOTES_KEY);
  const v = got[CONTACT_NOTES_KEY];
  if (!v || typeof v !== "object") return {};
  const out: ContactNotes = {};
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const note = n as { text?: unknown; at?: unknown };
    if (typeof note?.text === "string" && note.text.trim()) out[k] = { text: note.text.slice(0, NOTE_MAX), at: String(note.at ?? "") };
  }
  return out;
}

/** Saves one note; an empty note removes it. Returns the new map. */
export async function saveContactNote(to: string, text: string, now = new Date()): Promise<ContactNotes> {
  const notes = await loadContactNotes();
  const clean = text.trim().slice(0, NOTE_MAX);
  if (clean) notes[norm(to)] = { text: clean, at: now.toISOString() };
  else delete notes[norm(to)];
  await browser.storage.local.set({ [CONTACT_NOTES_KEY]: notes });
  return notes;
}
