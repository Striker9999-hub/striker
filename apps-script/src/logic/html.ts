/**
 * The HTML part of each email (sender 1.5.0), sent with the plain text the
 * way Gmail's compose window does: paragraphs and line breaks only. No
 * images, links, styles, tracking or remote content (NFR06). The plain text
 * stays the source: every content check runs on it.
 */

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Blank lines separate paragraphs; single line breaks stay line breaks (signature lines). */
export function plainToHtml(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.replace(/^\n+|\n+$/g, ""))
    .filter((p) => p.trim() !== "")
    .map((p) => `<p>${p.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("\n");
}
