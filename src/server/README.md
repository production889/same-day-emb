# src/server

Reserved for server-only code: data access, authorization checks, the AI
intake agent, payment webhooks.

Phase 1 has no backend, so this folder is intentionally empty apart from this
note. Rules for when code lands here:

1. Every module starts with `import "server-only";` so a client import fails the build.
2. Secrets are read here and nowhere else. Never through `NEXT_PUBLIC_*`.
3. Every exported function that touches data checks the session and the
   caller's permission itself. `src/proxy.ts` is not an authorization layer.
4. Inputs are parsed with the zod schemas in `src/domain` and `src/features/*/schema.ts`
   before use, even if the browser already validated them.
