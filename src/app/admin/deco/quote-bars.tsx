import { STATUS_LABELS } from "../format";
import type { QuoteStatus } from "@/server/db";

/**
 * Business Hub's "Current Orders" bar chart, drawn from the real quote counts by status. An SVG with widths as
 * attributes (the site's Content Security Policy allows no inline styles). The numbers are also written out, so
 * the chart is readable without seeing the bars.
 */
export function QuoteBars({ counts }: { counts: Record<QuoteStatus, number> }) {
  const rows = (Object.keys(STATUS_LABELS) as QuoteStatus[]).map((status) => ({ status, label: STATUS_LABELS[status], value: counts[status] }));
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.status} className="grid grid-cols-[9.5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm">
          <span className="text-right">{row.label}</span>
          <svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none" className="h-6 w-full">
            <rect x="0" y="0" width={(row.value / max) * 100} height="10" className="deco-bar" />
          </svg>
          <span className="font-semibold tabular-nums">{row.value}</span>
        </li>
      ))}
    </ul>
  );
}
