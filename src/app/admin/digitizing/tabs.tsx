import Link from "next/link";

const TABS = [
  { key: "orders", href: "/admin/digitizing", label: "Orders" },
  { key: "library", href: "/admin/digitizing/library", label: "Design library" },
] as const;

/** Orders and the design library, for the office. */
export function DigitizingTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Digitizing" className="flex flex-wrap gap-1.5">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-medium ${tab.key === current ? "bg-foreground text-ink" : "border border-line-strong text-foreground hover:bg-raised"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
