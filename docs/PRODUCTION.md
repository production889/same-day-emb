# Production: jobs, Today and the floor board

Step 1 of moving production off DecoNetwork. Code: `src/domain/production.ts` (rules, unit-tested),
`src/server/production-db.ts` (database, checks who is asking), `src/app/admin/today`, `src/app/admin/floor`.

## Jobs

- Every **approved or paid** quote becomes one job (`jobs` table), the first time any back office page that
  lists jobs loads. Quote approval itself is unchanged.
- The job starts with a **suggested** department and person: the quote's decoration method picks Embroidery or
  DTF; embroidery suggests the embroidery default person (see settings). Staff confirm with one click in the
  **Production** panel on the quote page, or change and save.
- Screen printing is defined but off: it can't be picked and has no filter yet.

## Ready to run

A job is ready only when every check that applies is done:

| Check | Done when | Marked by |
| --- | --- | --- |
| Paid | the quote has `paid_at` | Stripe or the office's Mark paid, as before |
| Garments in | staff mark them received | Production panel (Mark ordered, then Mark received). A non-draft `garment_orders` row also counts as ordered. |
| Logo digitized | a `.dst` file is attached to the quote and none of its digitizing orders is still out | Approving a design in the digitizing hub (`docs/DIGITIZING.md`), or the Files section on the quote page (embroidery only) |
| Proof approved | staff mark it | Production panel |

Start is refused until a job is ready. Done needs Start first. Production staff can start and finish their
own jobs and unassigned ones; the office can work any job.

## Pages

- **Today** (`/admin/today`, owner and front office; where the office lands after sign-in): counts, Due next
  filtered by department, Needs you (confirm jobs, unpaid balances, garments not ordered, logos to digitize,
  proofs waiting) and who has what on the floor.
- **Floor** (`/admin/floor`, anyone signed in, production staff included): Ready to run and Waiting on…,
  soonest due first, filter by department and person. Production staff see their own board first. No prices.
  Waiting on… can be narrowed to jobs waiting on payment, garments, or artwork / proof (All by default); a job
  waiting on more than one shows under each, and the counts follow the department and person chosen.
  Reloads every 30 seconds. Open DST downloads the newest DST on the job.

## Settings the owner hasn't decided (`/admin/today/settings`, owner only)

- Default person for DTF jobs (starts empty: nobody suggested).
- Default person for embroidery jobs (empty: the one active login whose first name is Javier).
- Send logos to digitizing once **paid** (default) or once **approved**. Changes what an unfinished embroidery
  job is shown waiting on.
- Whether every embroidery job needs an approved proof (default yes). DTF always does.
