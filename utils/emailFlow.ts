/**
 * The order of an email (draft quality fixes, 9 Dec 2026): greeting → who
 * you are → personal line (a company fact linked to your experience) →
 * proof → the ask → closing. Review warns when the ask isn't last or the
 * personal line sits after the ask. Warnings only: the email is yours.
 */
import type { EmailFlag } from "./emailAssembly";
import { looksLikeClosing, looksLikeGreeting } from "./sampleEmail";

/** A sentence that asks the reader for something. */
const ASK =
  /\?|\b(?:would you|could you|could we|can we|are you open|would it be|let me know|happy to (?:chat|talk|share|send|walk)|open to (?:a|an|hearing)|worth a|(?:quick|short|brief) (?:chat|call|conversation)|\d+[- ]?min(?:ute)?s?\b|a few minutes|point me to|the right person)/i;
/** A trailing thank-you is part of signing off, not content after the ask. */
const THANKS = /^(?:thanks|thank you|many thanks|i appreciate|appreciate)\b[^.!?]{0,60}[.!]?$/i;

const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();
const short = (t: string) => {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > 70 ? `${s.slice(0, 67)}…` : s;
};

/** The paragraphs between the greeting and the closing. */
export function middleParagraphs(text: string): string[] {
  const paras = text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paras.length && looksLikeGreeting(paras[0]!.split("\n")[0]!)) {
    const rest = paras[0]!.split("\n").slice(1).join("\n").trim();
    if (rest) paras[0] = rest;
    else paras.shift();
  }
  while (paras.length) {
    const lines = paras.at(-1)!.split("\n");
    const closingAt = lines.findIndex((l) => looksLikeClosing(l));
    if (closingAt < 0) break;
    const before = lines.slice(0, closingAt).join("\n").trim();
    if (before) {
      paras[paras.length - 1] = before;
      break;
    }
    paras.pop();
  }
  return paras;
}

export const isAsk = (paragraph: string) => ASK.test(paragraph);

/** Order warnings for one email; `personalLine` is the AI line in it, if any. */
export function flowFlags(text: string, personalLine?: string): EmailFlag[] {
  const paras = middleParagraphs(text);
  const asks = paras.map(isAsk);
  const firstAsk = asks.indexOf(true);
  if (firstAsk < 0) return [];
  const out: EmailFlag[] = [];
  const lastAsk = asks.lastIndexOf(true);
  const after = paras.slice(lastAsk + 1).filter((p) => !THANKS.test(p.replace(/\s+/g, " ").trim()));
  if (after.length)
    out.push({
      code: "flow_ask",
      severity: "warn",
      message: `The ask isn't last: “${short(after[0]!)}” comes after it. End with the ask, just before your closing.`,
      where: "body",
    });
  const line = personalLine ? norm(personalLine) : "";
  const lineAt = line ? paras.findIndex((p) => norm(p).includes(line)) : -1;
  if (lineAt > firstAsk)
    out.push({
      code: "flow_line",
      severity: "warn",
      message: "The personal line comes after the ask. Move it before the ask, after the sentence about who you are.",
      where: "body",
    });
  return out;
}
