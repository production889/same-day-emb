# Marketing videos

Where each video is, from idea to posted. It takes over from the Content Planner tabs of the marketing sheet.
Code: `src/domain/marketing.ts` (rules and the sheet reader, unit-tested), `src/server/marketing-db.ts` (database,
checks who is asking), `src/app/admin/marketing` (pages). Functional checks: `scripts/functional/marketing.mjs`.

`Not started -> Filming -> Editing -> Schedule post -> Posted`

- The board shows one month at a time, starting on the current one. The button on a card moves it to the next stage.
  Open the video to set any stage or change its details.
- Moving a video to Posted fills in today's date. Moving it back clears the date.
- **Due date** is the day a video should be posted by. Setting it also sets the planned month. From the day after,
  a video that isn't posted is marked late, and the "late" count at the top opens every late one from any month.
  In each stage, the soonest due come first.
- **Assigned to** is who does the next step. It is a name, not a login, so it can be anyone. It suggests people with
  a shop or marketing login. Nobody is notified.
- **Time in stage** counts days since the video entered its stage. Imported videos, and ones from before this was
  recorded, show a minimum ("3+ days") until they move.
- A posted video with a date counts in the month it went out. Any other video counts in its planned month, and
  one with no month is under Older posts. This is how the sheet counted.
- The owner, the front office and **Marketing** logins can all add, change and delete videos. A Marketing login
  opens nothing else.

## Instagram

The top of the board shows the shop's own account totals, requested for the last 28 days. It is read only and
separate from the videos. Setup, permissions and limits: [INSTAGRAM.md](INSTAGRAM.md).

## TikTok

Below it, the shop's own TikTok account: totals to date and its newest public videos. Also read only and separate from
the videos on the board. These are never figures for a period. Setup and limits: [TIKTOK.md](TIKTOK.md).

## Bringing in the sheet

**Import from the sheet** takes one Content Planner tab downloaded as CSV. Month headings become the planned month,
an empty status becomes Not started, and platform names are made the same (YT and YouTube, SDE and Same Day
Facebook). A video already here, by its link or by its name when it has no link, is left as it is. The import is
one way: nothing is written back to the sheet, and later changes in the sheet don't change videos already here.

## Not included

The sheet's Ads Planner and Marketing Calendar tabs, and its counts by style, actor and platform.
