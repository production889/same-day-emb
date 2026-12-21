/**
 * Shown while the queue loads. Only ever inside a page that has already checked sign-in: a route-wide
 * loading.tsx would stream a 200 before that check and turn the sign-in redirect into a client-side one.
 */
export function QueueSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="animate-pulse">
        <div className="mt-6 flex gap-3">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="h-9 w-28 rounded-md bg-raised/70" />
          ))}
        </div>
        <div className="mt-6 divide-y divide-line rounded-xl border border-line bg-charcoal">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex flex-col gap-2 px-5 py-5">
              <div className="h-4 w-2/3 rounded bg-raised" />
              <div className="h-3 w-1/3 rounded bg-raised/70" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
