import type { StolePlacementKind } from "@/config/pricing";

/**
 * Drawings of a stole for the price list, after the owner's printed stole sheet: a blue stole with gold trim
 * and the example design for each placement. The logo is a plain emblem, not the sheet's mascot artwork.
 * Plain SVG attributes only: the Content Security Policy allows no inline styles.
 */

const BLUE = "#2f5fae";
const GOLD = "#e0a43a";

const LONG_PHRASE = "FIRST GENERATION";

function Design({ kind }: { kind: StolePlacementKind }) {
  if (kind === "text") {
    return (
      <text x="32" y="186" textAnchor="middle" fill={GOLD} fontFamily="serif" fontSize="9" fontWeight="600">
        <tspan x="32">CLASS</tspan>
        <tspan x="32" dy="11">
          OF
        </tspan>
        <tspan x="32" dy="11">
          2026
        </tspan>
      </text>
    );
  }
  if (kind === "longText") {
    return (
      <text x="32" y="62" textAnchor="middle" fill={GOLD} fontFamily="serif" fontSize="10" fontWeight="600">
        {LONG_PHRASE.split("").map((letter, index) => (
          <tspan key={index} x="32" dy={index === 0 ? 0 : 12.5}>
            {letter === " " ? " " : letter}
          </tspan>
        ))}
      </text>
    );
  }
  return (
    <g>
      <circle cx="88" cy="196" r="13" fill={GOLD} />
      <polygon points="88,186 91,193 98,193 92.5,198 94.5,205 88,201 81.5,205 83.5,198 78,193 85,193" fill={BLUE} />
    </g>
  );
}

export function StoleArt({ kind, label }: { kind: StolePlacementKind; label: string }) {
  return (
    <svg viewBox="0 0 120 300" role="img" aria-label={label} className="mx-auto h-56 w-auto">
      <title>{label}</title>
      {/* Left and right panels, joined at the neck, with pointed ends. */}
      <polygon points="8,34 56,8 56,268 32,292 8,268" fill={BLUE} stroke={GOLD} strokeWidth="3" strokeLinejoin="round" />
      <polygon points="64,8 112,34 112,268 88,292 64,268" fill={BLUE} stroke={GOLD} strokeWidth="3" strokeLinejoin="round" />
      <line x1="50" y1="14" x2="50" y2="272" stroke={GOLD} strokeWidth="2" />
      <line x1="70" y1="14" x2="70" y2="272" stroke={GOLD} strokeWidth="2" />
      <Design kind={kind} />
    </svg>
  );
}
