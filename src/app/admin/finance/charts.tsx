/**
 * Small SVG charts for the Finance tab. Drawn on the server with SVG attributes only: the site's Content
 * Security Policy blocks inline styles, so there is no chart library and no `style`.
 */

import type { CostCategory } from "@/domain/quickbooks-report";

import { money } from "../format";

const compact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

/** A round number at or above `value`, for the top of an axis. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((multiple) => multiple * power >= value) ?? 10;
  return step * power;
}

export interface MonthBar {
  label: string;
  income: number;
  costs: number;
  net: number;
}

/** Income, costs and profit for each month, side by side. Losses go below the line. */
export function MonthlyChart({ months }: { months: MonthBar[] }) {
  const width = 760;
  const height = 300;
  const left = 56;
  const right = 8;
  const top = 12;
  const bottom = 28;
  const plotHeight = height - top - bottom;
  const ceiling = niceCeiling(Math.max(1, ...months.flatMap((month) => [month.income, month.costs, month.net])));
  const lowest = Math.min(0, ...months.map((month) => month.net));
  const floor = lowest < 0 ? -niceCeiling(-lowest) : 0;
  const y = (value: number) => top + ((ceiling - value) / (ceiling - floor)) * plotHeight;
  const zero = y(0);
  const slot = (width - left - right) / Math.max(1, months.length);
  const bar = Math.min(16, (slot - 10) / 3);
  const ticks = [ceiling, ceiling / 2, 0, ...(floor < 0 ? [floor] : [])];

  return (
    <figure className="min-w-0">
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Income, costs and profit by month" className="h-auto w-full min-w-[640px]">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "stroke-line-strong" : "stroke-line"} strokeWidth="1" />
              <text x={left - 6} y={y(tick) + 4} textAnchor="end" className="fill-slate text-[11px]">
                {compact.format(tick)}
              </text>
            </g>
          ))}
          {months.map((month, index) => {
            const x = left + index * slot + (slot - bar * 3 - 4) / 2;
            const rect = (value: number, offset: number, className: string, name: string) => (
              <rect x={x + offset} y={Math.min(y(value), zero)} width={bar} height={Math.max(1, Math.abs(zero - y(value)))} rx="2" className={className}>
                <title>{`${month.label} ${name}: ${money(value)}`}</title>
              </rect>
            );
            return (
              <g key={month.label}>
                {rect(month.income, 0, "fill-lime", "income")}
                {rect(month.costs, bar + 2, "fill-slate", "costs")}
                {rect(month.net, (bar + 2) * 2, month.net < 0 ? "fill-danger" : "fill-foreground", "profit")}
                <text x={x + (bar * 3 + 4) / 2} y={height - 8} textAnchor="middle" className="fill-slate text-[11px]">
                  {month.label.split(" ")[0]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate">
        <span className="inline-flex items-center gap-2">
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true"><rect width="10" height="10" rx="2" className="fill-lime" /></svg>Income
        </span>
        <span className="inline-flex items-center gap-2">
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true"><rect width="10" height="10" rx="2" className="fill-slate" /></svg>Costs and expenses
        </span>
        <span className="inline-flex items-center gap-2">
          <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden="true"><rect width="10" height="10" rx="2" className="fill-foreground" /></svg>Profit (red is a loss)
        </span>
      </figcaption>
    </figure>
  );
}

const GROUP_LABELS: Record<CostCategory["group"], string> = { COGS: "Job costs", Expenses: "Expense", OtherExpenses: "Other" };

/** The biggest cost lines, each as a bar against the biggest. */
export function CategoryBars({ categories, total }: { categories: CostCategory[]; total: number }) {
  const largest = Math.max(1, ...categories.map((category) => category.total));
  return (
    <ul className="space-y-3">
      {categories.map((category) => (
        <li key={`${category.group}:${category.name}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {category.name} <span className="text-xs text-slate">· {GROUP_LABELS[category.group]}</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {money(category.total)}
              {total > 0 ? <span className="ml-2 text-xs text-slate">{Math.round((category.total / total) * 100)}%</span> : null}
            </span>
          </div>
          <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="mt-1.5 h-2 w-full" aria-hidden="true">
            <rect width="100" height="4" rx="2" className="fill-raised" />
            <rect width={Math.max(0.5, (Math.max(0, category.total) / largest) * 100)} height="4" rx="2" className="fill-lime" />
          </svg>
        </li>
      ))}
    </ul>
  );
}
