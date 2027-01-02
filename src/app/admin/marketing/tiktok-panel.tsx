import Link from "next/link";

import { TIKTOK_PERIOD, TIKTOK_PROBLEMS, TIKTOK_TOTALS, TIKTOK_VIDEO_COUNTS, type TikTokVideo } from "@/domain/tiktok";
import { currentUser } from "@/server/auth";
import { readTikTok } from "@/server/tiktok";

import { shortDay } from "../production-ui";

const number = new Intl.NumberFormat("en-US");

function Frame({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby="tiktok" className="min-w-0 rounded-xl border border-line bg-charcoal p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="tiktok" className="font-semibold">
          TikTok
        </h2>
        {note ? <p className="min-w-0 text-sm break-words text-slate">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function TikTokLoading() {
  return (
    <Frame>
      <p className="mt-2 text-sm text-slate">Loading TikTok numbers…</p>
    </Frame>
  );
}

const NEEDS_APPROVAL = "TikTok hasn't allowed this connection to read";

/** The shop's own account. The videos below never wait for it, and a problem here stays here. */
export async function TikTokPanel() {
  const result = await readTikTok();
  if (!result.ok) {
    return (
      <Frame>
        <p className={`mt-2 text-sm ${result.problem === "not-connected" ? "text-slate" : "text-notice"}`}>{TIKTOK_PROBLEMS[result.problem]}</p>
        {(await currentUser())?.role === "owner" ? (
          <Link href="/admin/marketing/tiktok" className="mt-2 inline-block text-sm font-semibold hover:underline">
            {result.problem === "not-connected" ? "Connect TikTok" : "TikTok connection"}
          </Link>
        ) : null}
      </Frame>
    );
  }
  const { name, totals, videos } = result.summary;
  return (
    <Frame note={name ? `${name} · totals to date` : "Totals to date"}>
      {totals ? (
        <dl className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {TIKTOK_TOTALS.map((total) => {
            const value = totals[total.name];
            return (
              <div key={total.name} className="min-w-0">
                <dt className="text-sm text-slate">{total.label}</dt>
                <dd className={value === null ? "mt-1 text-sm leading-8 text-slate" : "mt-1 text-2xl font-semibold"}>{value === null ? "No figure" : number.format(value)}</dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-notice">{NEEDS_APPROVAL} the account&apos;s totals.</p>
      )}
      {videos === null ? (
        <p className="mt-3 text-sm text-notice">{NEEDS_APPROVAL} its videos.</p>
      ) : videos.length === 0 ? (
        <p className="mt-3 text-sm text-slate">TikTok lists no public videos for this account.</p>
      ) : (
        <NewestVideos videos={videos} />
      )}
      <p className="mt-3 text-sm text-slate">{TIKTOK_PERIOD}</p>
    </Frame>
  );
}

function NewestVideos({ videos }: { videos: TikTokVideo[] }) {
  return (
    <>
      <h3 className="mt-4 text-sm text-slate">Newest public videos, each counted since it was posted</h3>
      <ul className="mt-2 divide-y divide-line border-t border-line text-sm">
        {videos.map((video) => (
          <li key={video.id} className="grid gap-x-6 gap-y-2 py-3 md:grid-cols-[minmax(0,1fr)_26rem]">
            <div className="min-w-0 font-medium">
              {video.link ? (
                <a href={video.link} target="_blank" rel="noopener noreferrer" className="line-clamp-2 break-words hover:underline">
                  {video.title}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : (
                <p className="line-clamp-2 break-words">{video.title}</p>
              )}
              {video.postedOn ? <p className="font-normal text-slate">{`Posted ${shortDay(video.postedOn)}`}</p> : null}
            </div>
            <dl className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-4">
              {TIKTOK_VIDEO_COUNTS.map((count) => {
                const value = video.counts[count.name];
                return (
                  <div key={count.name} className="min-w-0">
                    <dt className="text-slate">{count.label}</dt>
                    <dd className={value === null ? "text-slate" : "font-semibold tabular-nums"}>{value === null ? "No figure" : number.format(value)}</dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
