---
status: in-review
branch: framer-landing
---
# Apply the approved Framer landing page design

## Goal
Replace the landing page presentation with the approved Framer design while the intake chat keeps
working exactly as before.

## Acceptance criteria
- [x] Cream background, dark type, composer, suggested prompts, three photos, footer.
- [x] The composer opens the working chat: uploads, estimate, contact form, saved transcript.
- [x] Back office and customer quote pages look and work as before.
- [x] No Content Security Policy errors in the browser.
- [x] Thread animation in CSS only, static with reduced motion.
- [x] Wordmark reads "SAME DAY" with no registration symbol.
- [x] "Talk to a human" opens a pop-up to text 909-264-4894. "Track an order" removed.
- [x] `npm run check` passes.
- [ ] Reviewer has compared the preview with the Framer design at desktop and phone widths.
- [ ] Switzer 700 in place, or the Archivo substitute approved.
- [ ] Original photo files in place of the screenshot crops.
- [ ] Thread animation matches the Framer original.

## Out of scope
`src/server/`, `src/app/api/`, `src/app/admin/`, `src/app/q/`, `src/domain/`.

## Missing from the owner
- Proof of self-hosting rights for Switzer, or approval of Archivo.
- The three original photos and confirmation they may be used.
- A recording or the exact values of the Framer thread animation.

## Log
- 2026-11-28 builder: built on `framer-landing`. Checked in Chrome at 1100 px and 390 px against a test
  database with stand-in services: typed message, suggested prompt, artwork upload and preview, contact
  form, finished request, pop-up. Not tested: item-photo upload on the new layout, Safari, Firefox.
  Stand-ins: Archivo font, photos cropped from the design screenshot, thread animation built from its
  description. Details in `docs/LANDING.md` on that branch.
