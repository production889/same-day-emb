import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { REVIEW_PERIOD_DAYS } from "@/server/ai/review";
import { requireOwner } from "@/server/auth";
import { listActiveGuidance, listReviews } from "@/server/db";

import { timestamp } from "../format";
import { approveAllAction, decideSuggestionAction, runReviewAction } from "./actions";
import { RunReviewButton } from "./run-review-button";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "Conversation review" };
// A review reads up to 40 chats in one AI request, which can take a minute.
export const maxDuration = 120;

const NOTICES: Record<string, string> = {
  done: "Review finished. It's at the top of the list below.",
  "no-chats": `No chats with a saved conversation in the last ${REVIEW_PERIOD_DAYS} days, so there was nothing to review.`,
  failed: "The review could not be completed. Try again in a minute.",
};

const cardClass = "rounded-2xl border border-line bg-charcoal p-6";

export default async function ConversationReviewPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireOwner();
  const { notice } = await searchParams;
  const noticeText = notice ? NOTICES[notice] : undefined;
  const [guidance, reviews] = await Promise.all([listActiveGuidance(), listReviews(8)]);

  return (
    <AdminShell active="review">
    <div className="mx-auto max-w-4xl px-5 py-12 md:px-8">
      <Link href="/admin" className="text-sm font-semibold text-lime hover:underline">
        Back to quotes
      </Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display-type text-title">Conversation review</h1>
          <p className="mt-2 max-w-2xl text-slate">
            An AI reads the last {REVIEW_PERIOD_DAYS} days of chats and suggests how the assistant could do better. Nothing
            changes until you approve a suggestion.
          </p>
        </div>
        <form action={runReviewAction}>
          <RunReviewButton />
        </form>
      </div>

      {noticeText ? (
        <p role="status" className="mt-6 rounded-lg border border-line-strong px-4 py-3">
          {noticeText}
        </p>
      ) : null}

      <section aria-labelledby="guidance-heading" className={`${cardClass} mt-8`}>
        <h2 id="guidance-heading" className="text-lg font-semibold">
          Guidance the assistant follows now
        </h2>
        {guidance.length === 0 ? (
          <p className="mt-3 text-slate">None yet. Approved suggestions appear here.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {guidance.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line p-4">
                <p className="min-w-0 flex-1">{item.guidance}</p>
                <form action={decideSuggestionAction}>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="decision" value="dismissed" />
                  <Button type="submit" size="md" variant="outline">
                    Remove
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      {reviews.length === 0 ? (
        <p className="mt-8 text-slate">No reviews yet. Run one after a few chats have come in.</p>
      ) : (
        reviews.map((review) => (
          <section key={review.id} aria-label={`Review from ${timestamp(review.created_at)}`} className={`${cardClass} mt-6`}>
            <h2 className="text-lg font-semibold">
              {timestamp(review.created_at)}
              <span className="font-normal text-slate">
                {" "}
                · {review.chats_reviewed} chat{review.chats_reviewed === 1 ? "" : "s"}
              </span>
            </h2>
            <p className="mt-3 leading-relaxed">{review.summary}</p>

            {review.findings.unansweredQuestions.length > 0 ? (
              <>
                <h3 className="mt-5 text-sm font-semibold tracking-wider text-slate uppercase">Questions it couldn&apos;t answer well</h3>
                <ul className="mt-2 list-disc pl-5 leading-relaxed">
                  {review.findings.unansweredQuestions.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </>
            ) : null}

            {review.findings.dropOffPoints.length > 0 ? (
              <>
                <h3 className="mt-5 text-sm font-semibold tracking-wider text-slate uppercase">Where customers left</h3>
                <ul className="mt-2 list-disc pl-5 leading-relaxed">
                  {review.findings.dropOffPoints.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold tracking-wider text-slate uppercase">Suggestions</h3>
              {review.suggestions.filter((suggestion) => suggestion.status === "pending").length > 1 ? (
                <form action={approveAllAction}>
                  <input type="hidden" name="reviewId" value={review.id} />
                  <Button type="submit" size="md">
                    Approve all
                  </Button>
                </form>
              ) : null}
            </div>
            {review.suggestions.length === 0 ? (
              <p className="mt-2 text-slate">None from this review.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {review.suggestions.map((suggestion) => (
                  <li key={suggestion.id} className="rounded-xl border border-line p-4">
                    <p className="font-semibold">{suggestion.title}</p>
                    <p className="mt-1.5">{suggestion.guidance}</p>
                    <p className="mt-1.5 text-sm text-slate">Why: {suggestion.reason}</p>
                    {suggestion.status === "pending" ? (
                      <div className="mt-3 flex flex-wrap gap-3">
                        <form action={decideSuggestionAction}>
                          <input type="hidden" name="id" value={suggestion.id} />
                          <input type="hidden" name="decision" value="approved" />
                          {/* With several waiting, Approve all above is the main button. */}
                          <Button type="submit" size="md" variant={review.suggestions.filter((entry) => entry.status === "pending").length > 1 ? "secondary" : "default"}>
                            Approve
                          </Button>
                        </form>
                        <form action={decideSuggestionAction}>
                          <input type="hidden" name="id" value={suggestion.id} />
                          <input type="hidden" name="decision" value="dismissed" />
                          <Button type="submit" size="md" variant="outline">
                            Dismiss
                          </Button>
                        </form>
                      </div>
                    ) : (
                      <p className={`mt-3 text-sm font-semibold ${suggestion.status === "approved" ? "text-lime" : "text-slate"}`}>
                        {suggestion.status === "approved" ? "Approved. The assistant follows this now." : "Dismissed."}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </div>
    </AdminShell>
  );
}
