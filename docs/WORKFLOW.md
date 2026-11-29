# Builder and reviewer workflow

How work moves through this repository without anyone pasting prompts between tools.

## The loop

1. The owner writes a task in `tasks/` (format in `tasks/README.md`) and sets it to `ready`, or opens a
   GitHub issue that mentions `@claude`.
2. The builder (Claude Code) works on a branch, runs `npm run check`, pushes, and opens a pull request.
3. "Checks" runs the type check, lint, unit tests, and build on the branch.
4. The reviewer comments on the pull request. A comment that mentions `@claude` sends the work back to
   the builder.
5. The owner looks at the Vercel preview link on the pull request and merges. Nothing else merges.

Rules for both roles are in `AGENTS.md`.

## What is in this branch

| File | What it does | Works today |
|---|---|---|
| `AGENTS.md`, `CLAUDE.md` | Shared rules every agent reads | Yes |
| `tasks/` | The task queue | Yes |
| `.github/workflows/checks.yml` | Checks on every branch push and pull request | Yes, once on GitHub |
| `.github/workflows/builder.yml` | Builder, started by an `@claude` mention | After owner setup |
| `.github/workflows/reviewer.yml` | Reviewer on each pull request | After owner setup |

## Commands

```
npm ci              # install exactly what the lock file lists
npm run check       # type check, lint, unit tests, production build
npm run typecheck   # each part on its own
npm run lint
npm run test
npm run build
npm run dev         # local site at http://localhost:3000
```

Local runs need `.env.local` (see `.env.example`). To test without real services, point `DATABASE_URL`
at a local Postgres and set `OPENAI_BASE_URL`, `RESEND_BASE_URL`, and `STRIPE_BASE_URL` to a local
stand-in server.

## Owner setup (one time)

These need the repository owner. No agent can do them.

1. Regain GitHub sign-in for the account that administers `production889/same-day-emb`.
2. Install the Claude GitHub App on this repository: https://github.com/apps/claude
3. Add one repository secret under Settings, Secrets and variables, Actions:
   - `CLAUDE_CODE_OAUTH_TOKEN`: uses a Claude subscription. Create it by running `claude setup-token` in
     a terminal. Or
   - `ANTHROPIC_API_KEY`: from the Claude Console, billed per use.
4. Under Settings, Branches, protect `main`: require a pull request and require the "Checks" job to pass.
   This is what makes "never merge" a rule GitHub enforces.
5. Merge this branch.

Costs: GitHub Actions minutes for every run, plus Claude usage (subscription or API). A long builder run
is capped at 45 minutes and 60 turns in `builder.yml`.

## Using ChatGPT as the reviewer

ChatGPT has no way into this repository on its own. Two options:

- Give ChatGPT GitHub access to this repository through its own GitHub connection. It then reads pull
  requests and comments on them; a comment that mentions `@claude` goes to the builder.
- Keep the Claude reviewer in `reviewer.yml` for code, and use ChatGPT for the design comparison, with
  the owner pasting the preview link.

## Known limits

- Vercel preview builds share the production database and real email. Agents must not use the chat on a
  preview.
- There are no automated browser tests in the repository yet. Visual checks are done by the builder in a
  local browser and by the reviewer on the preview.
- GitHub runs issue-comment workflows only from the default branch, so the builder and reviewer start
  working only after this branch is merged.
