import Link from "next/link";

/** Pieces the DecoNetwork-style listing pages share: folder tabs, the actions panel and the table footer. */

export interface DecoTab {
  key: string;
  href: string;
  label: string;
  /** Shown in brackets after the label, as Business Hub does; null for none. */
  count: number | null;
}

export function DecoTabs({ label, tabs, current }: { label: string; tabs: readonly DecoTab[]; current: string }) {
  return (
    <nav aria-label={label}>
      <ul className="deco-tabs">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link href={tab.href} aria-current={tab.key === current ? "page" : undefined} className="deco-tab">
              {tab.label}
              {tab.count !== null ? <span className="tabular-nums">({tab.count})</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The blue-headed panel on the right of a listing. Its children are real links and forms of the page. */
export function DecoActions({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <aside aria-label={title} className="deco-actions">
      <h2>{title}</h2>
      {children}
    </aside>
  );
}

/** "Displaying all 5 quotes" or "Displaying 12 of 40 quotes". Same Day OS lists have no pages, so there is no Previous or Next. */
export function DecoFooter({ shown, total, noun, children }: { shown: number; total: number; noun: string; children?: React.ReactNode }) {
  return (
    <div className="deco-footer">
      <div className="text-sm text-slate">{children}</div>
      <p aria-live="polite">
        {total === 0 ? (
          `No ${noun} found`
        ) : shown === total ? (
          <>
            Displaying <strong>all {total}</strong> {noun}
          </>
        ) : (
          <>
            Displaying <strong>{shown}</strong> of <strong>{total}</strong> {noun}
          </>
        )}
      </p>
    </div>
  );
}

export type DecoTone = "blue" | "yellow" | "green" | "mint" | "red" | "grey";

/** A status with Business Hub's colored square in front. The words carry the meaning; the square only repeats it. */
export function DecoStatus({ tone, children }: { tone: DecoTone; children: React.ReactNode }) {
  return (
    <span className="deco-status" data-tone={tone}>
      {children}
    </span>
  );
}


export { DecoSheet } from "./sheet";
