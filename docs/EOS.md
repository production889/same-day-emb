# The Big Picture (EOS tools from Traction)

Shown in the back office as **The Big Picture**; the code and the address keep the name `eos`.

`/admin/eos` in the back office, for the leadership team: the owner (Visionary) and anyone with the **Integrator**
role. Nobody else can open them or reach the data.

## Who sees what

The owner sees every tool. On **Who sees what** (`/admin/eos/access`, owner only) the owner ticks which tools each
Integrator can open; a new Integrator starts with **To-dos only**. Choices are kept in `eos_access`.

Each tool page, action and data function checks `requireEosTool(tool)` (`src/server/auth.ts`), so a tool that isn't
shared can't be opened or changed even with a link. The Overview, Start here guide, tabs and Level 10 page show only
shared tools; the V/TO shows company Rocks only to someone who can open Rocks, and a to-do shows the issue it came from
only to someone who can open Issues.

The Integrator role otherwise has the same access as the front office (quotes, invoices, customers, texts, Today, the
floor, digitizing, marketing), including approving quotes and finalizing invoices. It does not get API spend,
conversation review, staff logins or production settings (see `docs/STAFF.md`). The owner adds an Integrator on the
**Staff** tab like anyone else.

| Page | What it does |
| --- | --- |
| Start here (`/admin/eos/guide`) | Training for someone new: what each tool is, why it matters, how to use it here, when, and how a week runs. |
| Overview (`/admin/eos`) | Last week's Scorecard, this quarter's Rocks, open to-dos and issues, and the last meeting's rating. |
| Scorecard | Weekly numbers, each with one owner, a goal (at least / at most) and a kind (number, dollars, percent). 13 weeks, Monday to Sunday. Green on goal, red off. Taken-off numbers keep their history. |
| Rocks | 90-day priorities per calendar quarter, company or personal, on track / off track / done / not done, with the done rate. |
| Issues | This quarter's and the long-term list. Pick a top three (1–3), then solve each: what was decided, and a to-do that comes out of it. Solved issues can be reopened. |
| To-dos | Seven-day items with an owner and due date, and the share due in the last 7 days done on time. |
| Level 10 | The weekly meeting in EOS order (Segue, Scorecard, Rocks, Headlines, To-dos, IDS, Conclude) with a clock for each part. Saving the meeting keeps the date, headlines and each person's 1–10 rating. |
| V/TO | The eight questions, saved by section with who changed each last. Company Rocks come from the Rocks page. |
| Accountability | Seats in a tree: title, who sits in it (any name, login or not), roles, and who it reports to. A seat can't report to itself or a seat under it. |

Owners of numbers and Rocks are the leadership team: the owner and active Integrators. A to-do can go to anyone on the
team whose login is on, whatever their role (owner's decision, 2026-12-28); only the owner and Integrators given To-dos
can see it. Rows store the staff id or `owner`; someone whose login is turned off shows as "Former team member".

## Data

Tables `eos_measurables`, `eos_scores`, `eos_rocks`, `eos_issues`, `eos_todos`, `eos_meetings`, `eos_vto` and
`eos_seats` are created with the rest of the schema in `src/server/db.ts`. Weeks and quarters are on the shop's
calendar (`BUSINESS_TIME_ZONE`). Pure logic and its tests are in `src/domain/eos.ts`; storage in `src/server/eos-db.ts`.
