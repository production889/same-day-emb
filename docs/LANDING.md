# Landing page (approved Framer design)

Rebuilt by hand from the approved design screenshot. Framer does not export code this app can use.

## Where things are

- `src/components/home/landing.tsx`: header, hero, photo strip, footer.
- `src/features/intake/components/intake-chat.tsx`: the composer. It is the same working chat as before
  (uploads, estimate, contact form, saved transcript). Before the first message only the composer shows;
  after it, the conversation opens above.
- `src/app/globals.css`, section "Landing page theme": every colour and the thread animation, scoped to
  `.landing`. The back office and customer quote pages keep the dark theme.
- `src/config/site.ts`: `landing` (copy) and `starterPrompts` (the suggested prompts).
- `src/assets/landing/`: the three photos.
- `src/components/layout/hide-on-home.tsx`: hides the shared dark header and footer on `/`.

## Measured from the screenshot

Background `#f5f4ef`, text and button `#21251f`, secondary text about `#6b7066` (set to `#646960` for
contrast), hairlines `#dddfd6`, composer `#ffffff`, top line `#8157f6`.

## Stand-ins and open items

- Font: the design uses Switzer 700. Self-hosting rights are not confirmed (Fontshare's licence is reported
  to need written consent from Indian Type Foundry for self-hosted web fonts, and the site's security
  policy does not allow loading fonts from Fontshare's servers). The page uses Archivo, already
  self-hosted under the Open Font License, at normal width. Swap in `.landing-wordmark` and
  `.landing-headline` once rights are confirmed.
- Photos: cropped from the design screenshot at 319 x 196 px. Replace with the original files and confirm
  the right to use each photo.
- Thread animation: built from the description only (a light crosses the top once and leaves a stitched
  thread, colour taken from the screenshot's top line). CSS only; with reduced motion the thread is static.
- "Talk to a human" (footer) opens a small pop-up with the shop's text number and a button that opens the
  phone's messaging app. On a computer the button may do nothing, so the number is shown as text.
- "Track an order" from the design was removed at the owner's request.
- Wordmark is "SAME DAY" with no registration symbol.
