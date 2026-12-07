/**
 * The "Signal" mark (assets/icon/striker-32.svg, inline so it stays sharp at
 * small sizes) and a quiet pulse-line accent for Home and empty states.
 * Both are decoration only (aria-hidden) and never animate.
 */
import { useId } from "react";

export function SignalMark({ size = 30 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="signal-mark" viewBox="0 0 128 128" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}p`} gradientUnits="userSpaceOnUse" x1="12" y1="0" x2="96" y2="0">
          <stop offset="0" stopColor="#67E8F9" stopOpacity="0.3" />
          <stop offset="0.5" stopColor="#67E8F9" />
          <stop offset="0.75" stopColor="#67E8F9" />
          <stop offset="1" stopColor="#F0ABFC" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill="#000000" />
      <path d="M12 70 H34 L43 24 L54 106 L63 70 L69 56 L75 70 H94" fill="none" stroke={`url(#${id}p)`} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="104" cy="70" r="11" fill="#F0ABFC" />
    </svg>
  );
}

/** A faint pulse line that fades in, turns from the accent cyan to pink, and ends in a dot. */
export function PulseLine({ width = 220, className }: { width?: number; className?: string }) {
  const id = useId();
  return (
    <svg className={`pulse-line${className ? ` ${className}` : ""}`} viewBox="0 0 220 40" width={width} height={(width * 40) / 220} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}l`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="206" y2="0">
          <stop offset="0" stopColor="var(--primary)" stopOpacity="0" />
          <stop offset="0.55" stopColor="var(--primary)" stopOpacity="0.8" />
          <stop offset="1" stopColor="var(--pink)" />
        </linearGradient>
      </defs>
      <path d="M2 22 H120 L128 6 L138 36 L146 22 L151 16 L156 22 H204" fill="none" stroke={`url(#${id}l)`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="210" cy="22" r="4" fill="var(--pink)" />
    </svg>
  );
}
