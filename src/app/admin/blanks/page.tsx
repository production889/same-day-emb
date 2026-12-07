import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCents } from "@/domain/invoice";
import { blankImageUrl, toGrid, type BlankGrid } from "@/domain/blanks";
import { requireAdmin } from "@/server/auth";
import { countQuotesByStatus } from "@/server/db";
import { SsError, getStyle, isSsConfigured, searchStyles, styleSkus, type SsFailure, type SsStyle } from "@/server/ssactivewear";

import { AdminTabs } from "../admin-tabs";

export const metadata: Metadata = { title: "Blanks" };
export const dynamic = "force-dynamic";

const FAILURES: Record<SsFailure, string> = {
  off: "S&S isn't connected yet.",
  "bad-login": "S&S didn't accept the account number and API key. Check them in Vercel.",
  busy: "S&S asked us to slow down (60 lookups a minute). Try again in a minute.",
  failed: "S&S didn't answer. Try again in a minute.",
};

async function attempt<T>(work: () => Promise<T>): Promise<{ value: T } | { failure: SsFailure }> {
  try {
    return { value: await work() };
  } catch (error) {
    if (error instanceof SsError) return { failure: error.reason };
    throw error;
  }
}

/** Looks up S&S Activewear styles, stock by color and size, and your cost. For staff only. */
export default async function BlanksPage({ searchParams }: { searchParams: Promise<{ q?: string; style?: string }> }) {
  await requireAdmin();
  const { q = "", style = "" } = await searchParams;
  const query = q.trim().slice(0, 80);
  const styleID = /^\d{1,9}$/.test(style) ? Number(style) : null;
  const counts = await countQuotesByStatus();
  const connected = isSsConfigured();

  const results = connected && query !== "" && styleID === null ? await attempt(() => searchStyles(query)) : null;
  const detail =
    connected && styleID !== null
      ? await attempt(async () => {
          const [found, skus] = await Promise.all([getStyle(styleID), styleSkus(styleID)]);
          return { found, grid: toGrid(skus) };
        })
      : null;

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h1 className="display-type text-title">Blanks</h1>
      <p className="mt-2 max-w-2xl text-slate">S&amp;S Activewear stock and your cost. Costs are for you only; customers never see them. Orders are still placed by hand.</p>

      <AdminTabs active="blanks" counts={counts} />

      {!connected ? (
        <section className="mt-5 rounded-2xl border border-line bg-charcoal p-6">
          <h2 className="font-semibold">S&amp;S isn&apos;t connected yet</h2>
          <p className="mt-1 text-sm text-slate">Add SS_ACCOUNT_NUMBER and SS_API_KEY in Vercel (Production), then redeploy.</p>
        </section>
      ) : (
        <>
          <form action="/admin/blanks" method="get" className="mt-5 flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1.5 text-sm font-semibold">
              Style, brand or item
              <Input name="q" defaultValue={query} maxLength={80} placeholder="Gildan 5000, 18500, hoodie" autoComplete="off" className="h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
            </label>
            <Button type="submit" size="md">
              Search S&amp;S
            </Button>
          </form>

          {results && "failure" in results ? <Failure reason={results.failure} /> : null}
          {results && "value" in results ? <StyleList styles={results.value} query={query} /> : null}

          {detail && "failure" in detail ? <Failure reason={detail.failure} /> : null}
          {detail && "value" in detail ? <StyleDetail style={detail.value.found} styleID={styleID ?? 0} grid={detail.value.grid} query={query} /> : null}
        </>
      )}
    </div>
  );
}

function Failure({ reason }: { reason: SsFailure }) {
  return (
    <p role="alert" className="mt-5 font-semibold text-notice">
      {FAILURES[reason]}
    </p>
  );
}

const styleLabel = (style: SsStyle) => `${style.brandName} ${style.styleName}`.trim();

function StyleList({ styles, query }: { styles: SsStyle[]; query: string }) {
  if (styles.length === 0) return <p className="mt-5 text-slate">Nothing at S&amp;S matches &ldquo;{query}&rdquo;.</p>;
  return (
    <ul className="mt-5 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-charcoal">
      {styles.map((style) => (
        <li key={style.styleID}>
          <Link href={`/admin/blanks?q=${encodeURIComponent(query)}&style=${style.styleID}`} className="flex items-center gap-4 px-6 py-3 hover:bg-raised/60">
            {/* eslint-disable-next-line @next/next/no-img-element -- served by this site; next/image sets an inline style the CSP blocks */}
            {blankImageUrl(style.image) ? <img src={blankImageUrl(style.image) ?? ""} alt="" className="size-14 shrink-0 rounded-md bg-white object-contain" /> : <span className="size-14 shrink-0 rounded-md bg-raised" />}
            <span className="min-w-0">
              <span className="block font-semibold">{styleLabel(style)}</span>
              <span className="block text-sm text-slate">{style.title}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function StyleDetail({ style, styleID, grid, query }: { style: SsStyle | null; styleID: number; grid: BlankGrid; query: string }) {
  const costs = grid.colors.flatMap((color) => color.cells.map((cell) => cell?.costCents ?? null)).filter((cost): cost is number => cost !== null);
  const low = costs.length ? Math.min(...costs) : null;
  const high = costs.length ? Math.max(...costs) : null;
  return (
    <section aria-labelledby="style-heading" className="mt-5">
      {query ? (
        <Link href={`/admin/blanks?q=${encodeURIComponent(query)}`} className="text-sm font-semibold text-slate hover:text-lime">
          ← Back to results
        </Link>
      ) : null}
      <h2 id="style-heading" className="mt-2 text-xl font-semibold">
        {style ? styleLabel(style) : `Style ${styleID}`}
      </h2>
      {style?.title ? <p className="text-slate">{style.title}</p> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {blankImageUrl(style?.image ?? null) ? <img src={blankImageUrl(style?.image ?? null) ?? ""} alt={style ? styleLabel(style) : ""} className="mt-3 size-40 rounded-lg bg-white object-contain" /> : null}
      <p className="mt-1 text-sm text-slate">
        Your cost: {low === null || high === null ? "not given by S&S" : low === high ? `${formatCents(low)} a piece` : `${formatCents(low)} to ${formatCents(high)} a piece, by size and color`}. Stock is the total across S&amp;S
        warehouses, as of now.
      </p>
      {grid.colors.length === 0 ? (
        <p className="mt-4 text-slate">S&amp;S returned no colors or sizes for this style.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-charcoal">
          <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs tracking-wider text-slate uppercase">
                <th scope="col" className="px-4 py-3 font-semibold">
                  Color
                </th>
                {grid.sizes.map((size) => (
                  <th key={size} scope="col" className="px-3 py-3 text-right font-semibold">
                    {size}
                  </th>
                ))}
                <th scope="col" className="px-4 py-3 text-right font-semibold">
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {grid.colors.map((color) => (
                <tr key={color.name} className="border-b border-line last:border-b-0">
                  <th scope="row" className="px-4 py-2.5 font-semibold">
                    <span className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {blankImageUrl(color.frontImage) ? <img src={blankImageUrl(color.frontImage) ?? ""} alt="" className="size-12 shrink-0 rounded-md bg-white object-contain" /> : null}
                      {color.name}
                    </span>
                  </th>
                  {color.cells.map((cell, index) => (
                    <td key={grid.sizes[index]} className={`px-3 py-2.5 text-right ${cell === null ? "text-slate" : cell.qty === 0 ? "text-danger" : ""}`}>
                      {cell === null ? "–" : cell.qty.toLocaleString("en-US")}
                      {cell?.costCents != null ? <span className="block text-xs text-slate">{formatCents(cell.costCents)}</span> : null}
                    </td>
                  ))}
                  <td className="px-4 py-2.5 text-right font-semibold">{color.totalQty.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
