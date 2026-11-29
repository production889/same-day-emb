import { cn } from "cn";

/**
 * Original Same Day EMB mark: a zigzag stitch that reads as a bolt.
 * A zigzag is both the path a needle takes and the shape of lightning.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn("h-7 w-auto", className)}
    >
      <path
        d="M16 2 5 13.5h10L7 30"
        stroke="var(--sde-lime)"
        strokeWidth="3.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="2" r="1.9" fill="var(--sde-lime)" />
      <circle cx="7" cy="30" r="1.9" fill="var(--sde-lime)" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="display-type text-[1.05rem] leading-none tracking-[0.02em] whitespace-nowrap uppercase">
        Same Day EMB
      </span>
    </span>
  );
}
