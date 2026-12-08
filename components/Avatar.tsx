/**
 * A round avatar with a company's or person's first letter, tinted from a
 * palette of 8 (design system §2.3). The tint is chosen from the name, so
 * the same company always gets the same colour on every screen.
 */
export const AVATAR_TONES = 8;

export function avatarTone(name: string): number {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return (h % AVATAR_TONES) + 1;
}

export function Avatar({ name }: { name: string }) {
  const letter = name.trim().match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "?";
  return (
    <span className={`avatar av-${avatarTone(name)}`} aria-hidden="true">
      {letter}
    </span>
  );
}
