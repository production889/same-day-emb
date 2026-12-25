# Builder and reviewer workflow

How work moves through this repository without anyone pasting prompts between tools.

**Status: switched off.** The builder and reviewer do nothing until the owner completes "Owner
activation" below. "Checks" is the only workflow that runs today.

## The loop

1. A person on the allow-list starts the builder: by running the Builder workflow for a task file, or by
   mentioning `@claude` in an issue or pull request. Nothing starts by itself (`tasks/README.md`).
2. The builder (Claude Code) works on a branch, runs `npm run check`, pushes, and opens a pull request.
3. "Checks" runs the type check, lint, unit tests, build, and the functional tests. The builder starts
   Checks and the review for its own branches, because pushes made inside a workflow do not start them.
4. The reviewer reads the pull request and posts one comment with its findings and a verdict.
5. If the verdict is "changes requested", the reviewer asks the builder for a correction. This happens at
   most twice per pull request. Then the pull request gets the `needs-owner-review` label and both agents
   stop until the owner removes it.
6. The owner looks at the Vercel preview link and merges. Nothing else merges.

Rules for both roles are in `AGENTS.md`.

## Who can start the builder

`scripts/agents/guard.mjs` runs before Claude does, always from the main branch, and stops the run
unless all of these hold. The rules are in `scripts/agents/decide.mjs` and are unit-tested.

| Check | Where it is set |
|---|---|
| Agents are switched on | Repository variable `AGENTS_ENABLED` = `true` |
| A Claude secret exists | Repository secret (see activation) |
| The person is on the allow-list | Repository variable `AGENT_ALLOWED_USERS`, GitHub logins separated by commas |
| For a mention: written by a person, not a bot, who has write access, and contains `@claude` | GitHub |
| For a correction: asked for by the reviewer workflow or an allowed person, and fewer than two so far | Labels `agent-correction-1`, `agent-correction-2` |
| The owner is not reviewing | No `needs-owner-review` label |

## What stops loops and duplicates

- Comments written by bots never start the builder, so the agents cannot start each other by commenting.
- The reviewer starts a correction through a direct workflow call, and the guard counts those: two, then
  the owner.
- One builder run at a time per issue, pull request or task; a second request waits.
- One review per pull request; a newer push replaces a review still running.
- The reviewer ignores drafts, pull requests from other copies of the repository, and label changes.

## How the reviewer posts

Claude in the reviewer has four tools: read, search, list, and write a file. It cannot post, push, or run
commands. It writes `agent-review/findings.md` and `agent-review/verdict.txt`; a plain workflow step
posts the findings with the workflow's own GitHub token (`pull-requests: write`). If no verdict is
written, the run fails and nothing is posted.

To prove the posting permission without any AI or secret, add the label `agent-selftest` to a pull
request from a branch of this repository, or run the Reviewer workflow by hand with "selftest" ticked.
It posts one test comment.

## Test isolation

- `npm run test:functional` (`scripts/functional/run.mjs`) is the only way functional tests run.
- It stops before starting anything unless `TEST_DATABASE_URL` is set, points at this machine, and names
  a database containing "test". `DATABASE_URL` is never used as a fallback.
- It starts its own stand-ins for OpenAI, Resend and Stripe on this machine and gives the site an
  environment built from scratch, so a real key in the caller's environment does not reach the site.
- It also starts several copies of the database setup (`src/server/db.ts`) at once, in a temporary schema of
  the test database, to prove that server instances starting together do not deadlock.
- In "Checks" it runs against a throwaway Postgres that exists only for that run. No secret is involved.
- Vercel preview builds have no database setting (checked 2026-11-28), so the chat fails there and a
  preview cannot touch production data. Previews are for looking at pages. An earlier version of this
  file said previews share the production database; that was wrong.

## Commands

```
npm ci                    # install exactly what the lock file lists
npm run check             # type check, lint, unit tests, production build
npm run build && TEST_DATABASE_URL=postgres://USER@127.0.0.1:5432/sde_functional_test npm run test:functional
npm run dev               # local site at http://localhost:3000
```

## Owner activation (one time, in this order)

These need the repository owner. No agent can or may do them.

1. Regain GitHub sign-in for the account that administers `production889/same-day-emb`.
2. Merge this branch. GitHub runs the mention and manual workflows only from the main branch.
3. Run the reviewer self-test (above) and confirm the test comment appears.
4. Install the Claude GitHub App on this repository: https://github.com/apps/claude
5. Add one repository secret under Settings, Secrets and variables, Actions:
   - `CLAUDE_CODE_OAUTH_TOKEN`: uses a Claude subscription. Create it by running `claude setup-token`. Or
   - `ANTHROPIC_API_KEY`: from the Claude Console, billed per use.
6. Under Settings, Branches, add a rule for `main`: tick "Require a pull request before merging" and
   "Require status checks to pass", and select the checks named `check` and `functional`. This is what
   makes "never merge" a rule GitHub enforces. After this, nothing can push straight to `main`, including
   a Claude chat session acting on your "merge"; merging is then done with the Merge button on the pull
   request, so finish step 1 first.
7. Under Settings, Actions, General, Workflow permissions, tick "Allow GitHub Actions to create and
   approve pull requests". The builder needs it to open a pull request for a task.
8. Add two repository variables under Settings, Secrets and variables, Actions, Variables:
   - `AGENT_ALLOWED_USERS`: the GitHub logins allowed to start the builder.
   - `AGENTS_ENABLED`: `true`. This is the on switch. Delete it or set it to anything else to stop both
     agents at once.

Costs: GitHub Actions minutes for every run, plus Claude usage (subscription or API). The builder is
capped at 45 minutes per run and the reviewer at 20.

## Not yet proven

None of the builder or reviewer steps has run, because they cannot run before activation. The first
activation should be watched. In particular:

- Whether Claude Code in these workflows accepts runs started by `github-actions[bot]` with the
  `allowed_bots` setting as written.
- Whether the tool allow-lists are enough for the builder to commit, push and open a pull request.
- The workflow files were checked as valid YAML only, not with a workflow linter.
- Whether Checks started by hand for a branch counts toward the required checks on its pull request.

## Smoke test after activation

`tasks/002-smoke-test.md` is a documentation-only task for the first supervised run. Start it from the
Actions tab (Builder, Run workflow, mode `task`, task `tasks/002-smoke-test.md`) and watch each stage.
It uses paid AI time, so it runs only when the owner starts it.

## Using ChatGPT as the reviewer

ChatGPT has no way into this repository on its own. Two options:

- Give ChatGPT GitHub access to this repository through its own GitHub connection. It reads pull requests
  and comments on them. Its comments start the builder only if it posts as a person on the allow-list.
- Keep the Claude reviewer for code, and use ChatGPT for the design comparison with the preview link.
