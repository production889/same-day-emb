import { INSTAGRAM_METRICS, INSTAGRAM_PERIOD, INSTAGRAM_PROBLEMS } from "@/domain/instagram";
import { readInstagram } from "@/server/instagram";

const number = new Intl.NumberFormat("en-US");

function Frame({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="instagram" className="rounded-xl border border-line bg-charcoal p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="instagram" className="font-semibold">
          Instagram
        </h2>
        {note ? <p className="text-sm text-slate">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function InstagramLoading() {
  return (
    <Frame>
      <p className="mt-2 text-sm text-slate">Loading Instagram numbers…</p>
    </Frame>
  );
}

/** The shop's own account totals. The videos below never wait for it, and a problem here stays here. */
export async function InstagramPanel() {
  const result = await readInstagram();
  if (!result.ok) {
    return (
      <Frame>
        <p className={`mt-2 text-sm ${result.problem === "not-connected" ? "text-slate" : "text-notice"}`}>{INSTAGRAM_PROBLEMS[result.problem]}</p>
      </Frame>
    );
  }
  const { username, followers, totals } = result.summary;
  const figures = [{ label: "Followers now", value: followers }, ...INSTAGRAM_METRICS.map((metric) => ({ label: metric.label, value: totals[metric.name] }))];
  return (
    <Frame note={`@${username} · ${INSTAGRAM_PERIOD.short}`}>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 xl:grid-cols-6">
        {figures.map((figure) => (
          <div key={figure.label} className="min-w-0">
            <dt className="text-sm text-slate">{figure.label}</dt>
            <dd className={figure.value === null ? "mt-1 text-sm leading-8 text-slate" : "mt-1 text-2xl font-semibold"}>{figure.value === null ? "No figure" : number.format(figure.value)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm text-slate">{INSTAGRAM_PERIOD.note} Its figures can be up to 48 hours behind. Accounts reached and engaged are its estimates.</p>
    </Frame>
  );
}
