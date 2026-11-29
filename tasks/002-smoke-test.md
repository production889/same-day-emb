---
status: ready
branch: smoke-test-docs
---
# Smoke test: one documentation line, end to end

## Goal
Prove the builder, Checks, and the reviewer work together on a change that cannot affect the site. Run
it once, watched, after owner activation.

## Acceptance criteria
- [ ] The builder creates the branch `smoke-test-docs` from `main`.
- [ ] The only files changed are `docs/WORKFLOW.md` and this task file.
- [ ] `docs/WORKFLOW.md` gains a section at the end titled "Smoke test log" with one line: the date and
      "Builder and reviewer completed the smoke test."
- [ ] `npm run check` passes.
- [ ] A pull request is open against `main`. Nothing is merged.
- [ ] Checks ran on the branch and passed, including the functional tests.
- [ ] The reviewer posted one comment with a verdict.
- [ ] A line is added to this file's Log.

## Out of scope
Everything under `src/`, `scripts/`, `.github/`, and every other file. No code, no configuration.

## Missing from the owner
Nothing. Needs activation first (`docs/WORKFLOW.md`).

## What to watch for
- The guard job says "RUN" for an allowed person and "STOP" for anyone else.
- The reviewer's comment appears on the pull request.
- If the reviewer asks for changes, at most two corrections happen, then the pull request gets the
  `needs-owner-review` label.

## Log
- 2026-11-28 written. Not run: the agents are switched off.
