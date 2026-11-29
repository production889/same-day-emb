# Task files

One file per task, named `NNN-short-name.md`. This folder is a written record of what was asked, what
was built, and what is still open. **It is not an automatic queue.** Nothing watches this folder, and
changing a status here starts nothing.

## How a task gets started

A person starts every task. Two ways, both limited to people on the owner's allow-list:

1. On GitHub, open the Actions tab, choose "Builder", click "Run workflow", pick mode `task`, and enter
   the file path, such as `tasks/002-short-name.md`.
2. Mention `@claude` in an issue or pull request and name the task file.

Either way the builder reads the file, works on the branch it names, and opens a pull request.

## Statuses

Statuses are notes for people and agents reading the file. Whoever does the step updates the line.

| Status | Meaning | Who sets it |
|---|---|---|
| `draft` | Still being written; do not start | Owner or reviewer |
| `ready` | Approved to build; waiting for a person to start it | Owner |
| `building` | A builder is working on it | Builder |
| `in-review` | Branch pushed, waiting for review | Builder |
| `changes-requested` | Reviewer found problems | Reviewer |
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
