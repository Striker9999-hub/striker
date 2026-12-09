/**
 * M11 wizard: an annotated sketch of the Google screen a step happens on,
 * with the thing to click marked. Drawn in HTML, so it follows the theme and
 * stays readable; the alt text says the same in words. Replaced by real
 * screenshots once they're taken in a clean account (docs/guide/screenshots.md).
 */
import type { ReactNode } from "react";

export type PictureLine =
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "button"; text: string; primary?: boolean; mark?: number }
  | { kind: "toggle"; text: string; on: boolean; mark?: number }
  | { kind: "menu"; items: { text: string; mark?: number }[] }
  | { kind: "link"; text: string; mark?: number };

function Mark({ n }: { n?: number }) {
  return n ? (
    <span className="pic-mark" aria-hidden="true">
      {n}
    </span>
  ) : null;
}

function Line({ line }: { line: PictureLine }): ReactNode {
  switch (line.kind) {
    case "text":
      return <p className={line.muted ? "pic-muted" : undefined}>{line.text}</p>;
    case "button":
      return (
        <span className={`pic-btn${line.primary ? " pic-primary" : ""}${line.mark ? " pic-marked" : ""}`}>
          {line.text}
          <Mark n={line.mark} />
        </span>
      );
    case "toggle":
      return (
        <p className={`pic-toggle${line.mark ? " pic-marked" : ""}`}>
          {line.text} <span className={`pic-switch${line.on ? " on" : ""}`} />
          <Mark n={line.mark} />
        </p>
      );
    case "menu":
      return (
        <ul className="pic-menu">
          {line.items.map((i) => (
            <li key={i.text} className={i.mark ? "pic-marked" : undefined}>
              {i.text}
              <Mark n={i.mark} />
            </li>
          ))}
        </ul>
      );
    case "link":
      return (
        <span className={`pic-link${line.mark ? " pic-marked" : ""}`}>
          {line.text}
          <Mark n={line.mark} />
        </span>
      );
  }
}

/** One sketched window: its title bar, then the lines; `alt` describes the clicks. */
export function SetupPicture({ title, lines, alt }: { title: string; lines: PictureLine[]; alt: string }) {
  return (
    <figure className="setup-pic" role="img" aria-label={alt}>
      <div className="pic-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <b>{title}</b>
      </div>
      <div className="pic-body" aria-hidden="true">
        {lines.map((l, i) => (
          <Line key={i} line={l} />
        ))}
      </div>
    </figure>
  );
}
