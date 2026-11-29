# Task queue

One file per task, named `NNN-short-name.md`. The builder takes the lowest-numbered task whose status is
`ready`. The full process is in `docs/WORKFLOW.md`.

## Statuses

| Status | Meaning | Who sets it |
|---|---|---|
| `draft` | Still being written; do not start | Owner or reviewer |
| `ready` | Approved to build | Owner |
| `building` | A builder is working on it | Builder |
| `in-review` | Branch pushed, waiting for review | Builder |
| `changes-requested` | Reviewer found problems; back to the builder | Reviewer |
| `approved` | Reviewer is satisfied; waiting for the owner to merge | Reviewer |
| `merged` | Live | Owner |
| `blocked` | Needs something only the owner can supply | Anyone, with the reason |

## Task file format

```
---
status: ready
branch: short-branch-name
---
# Title

## Goal
One or two sentences.

## Acceptance criteria
- [ ] Checkable statements.

## Out of scope
What not to touch.

## Missing from the owner
Assets, values, or decisions the builder must not invent.

## Log
- YYYY-MM-DD builder/reviewer: what happened, what was tested, what is still a stand-in.
```
