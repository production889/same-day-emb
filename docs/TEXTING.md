# Texting (Twilio)

The shop texts customers from its approved toll-free number, 877-774-8398, through Twilio. Everything
here is off until the Twilio settings below exist.

## What it does

| Where | What is texted | To |
| --- | --- | --- |
| Quote page, Follow up | The follow-up, as edited on the page (**Send text**) | Customer |
| Approving a quote | "your quote ... is ready" + quote link | Customer |
| Send payment link to customer | "ready for payment" + pay link | Customer |
| Invoice page, Customer's copy | **Text the invoice link** (pay link, or download link once paid) | Customer |
| The owner's assistant, `POST /api/messages` (`docs/AGENT_API.md`) | Whatever the assistant wrote, up to 1500 characters | Customer |
| Texts tab, **New text** | Whatever staff wrote, to a customer they pick or a number they type | Customer |
| A chat finishes with a new quote | "New quote waiting" + back office link | Owner |
| A quote or invoice is paid through Stripe | "Paid: ..." + link (not for payments staff record themselves) | Owner |
| A customer texts the shop | "Text from ..." + link to answer it | Owner |

Customer texts land in the **Texts** tab, one conversation per number, matched to the customer's newest
request and invoice by phone. Staff reply there. `@invoice` in a reply makes a draft invoice from the
conversation and is never sent to the customer (`docs/INVOICING.md`).

The search box above the conversations looks through customers' names, companies, emails and numbers, and
every message sent or received. When a message matches, the list shows that message and its date.

Conversations are grouped by the day of their newest text, in the shop's time. The newest day starts open and
the others minimized, each with its number of conversations and new texts. An open day shows 10, then
**Show more**. Search results are not grouped.

An open conversation scrolls in its own box, starting at the newest text, with the reply box right under it.
A new text keeps it at the bottom, unless someone has scrolled up to read older ones.

Each conversation in the list shows a small preview of its newest picture, whether the customer or the shop
sent it. A picture that hasn't been copied from Twilio yet shows once the conversation is opened.

The number beside **Texts** in the menu is how many conversations are waiting for a reply: the customer wrote
last. Reading a text doesn't lower it; answering does. Numbers that replied STOP are left out, and so are
texts the AI is handling, unless it hasn't answered within ten minutes.

Code: `src/server/twilio.ts` (API and signature check), `src/server/texting.ts` (rules),
`src/server/sms-db.ts` (storage), `src/app/api/twilio/sms/route.ts` (incoming texts),
`src/app/admin/texts/` (Texts tab).

## Customer profiles

Each conversation can belong to a customer, so their texts, emails and Instagram are one click apart.

- A number belongs to the customer staff linked it to (`customer_phones`). Without a link, it is matched
  only when exactly one customer has that phone. Names are never used to guess.
- **Link to customer** picks an existing customer or adds one. An email that is already on file links to
  that customer. Several numbers can be linked to one customer.
- **Open Gmail** opens the shop's mailbox (`GMAIL_INTAKE_ADDRESS`, default sales@samedayemb.com) searching
  for mail to and from the customer. Staff must be signed in to it. Nothing is read or copied.
- **Open Instagram** opens the customer's profile.

Code: `src/server/customer-links.ts`, `src/domain/customer-profile.ts`.

## Pictures staff send

**New text** and **Reply** take up to 5 pictures. The browser redraws each as a JPEG of 700 KB or less,
which also removes location data. They are stored with the assistant's uploads, because Twilio fetches
them by address without a login: anyone with the exact address can open one, and it can't be guessed.
Twilio sends a text with pictures as an MMS, which it bills at a higher rate than a plain text.
`sms_messages.sent_media` holds the addresses.

## Rules the code enforces

- A number that replied STOP (or that Twilio reports as unsubscribed, error 21610) is never texted until it
  replies START. Staff are told why a text was not sent.
- Incoming texts are accepted only with a valid `X-Twilio-Signature` (HMAC-SHA1 of the URL and sorted
  parameters with the Auth Token, per twilio.com/docs/usage/security). Each Twilio message id is saved once.
- A customer's text is data. Nothing in it is acted on except STOP and START. "I paid" marks nothing paid.
- No automatic replies to customers. Twilio sends its own STOP/HELP replies for toll-free numbers.
- Pictures customers text are counted, not downloaded. Open them in the Twilio console.
- The chat shows a consent line under every phone box (`landing.smsConsent` in `src/config/site.ts`).
  It should match the opt-in described to Twilio in the toll-free verification.

## Turning it on (owner steps)

In Vercel, Production:

1. `TWILIO_ACCOUNT_SID`: from the Twilio console home page (starts with `AC`).
2. `TWILIO_AUTH_TOKEN`: from the same page. Secret.
3. `TWILIO_FROM_NUMBER`: `+18777748398`.
4. `OWNER_ALERT_PHONE`: the mobile that should get alerts. Leave it out for no alerts.

In Twilio, **Phone Numbers → Manage → Active numbers → +1 877-774-8398 → Messaging configuration**:
set **A message comes in** to Webhook, `https://samedayembroidery.ai/api/twilio/sms`, HTTP POST. If the
number belongs to a Messaging Service, set the same URL on the service's Integration page instead. The URL
must match `SITE_URL` exactly, or the signature check refuses Twilio's posts.

## Not run for real

Every Twilio call was run against the stand-in in `scripts/functional/stand-ins.mjs`, which signs and
checks with the same algorithm as the site. No real text has been sent or received.

## AI quote agent on the text line

`src/server/sms-agent.ts`. The same intake agent as the website chat (`src/server/ai/intake-agent.ts`,
`channel: "sms"`) collects order details by text.

- **Who it answers:** a number with no earlier texts, or any text that mentions a quote (the home page's
  "Text us for an instant quote" button, shown on phones, pre-fills "Hi! I'd like an instant quote.").
  It keeps answering that number until the request is finished (awaiting approval), the owner pauses it,
  or a limit is hit. After that, texts go to the owner as before.
- **First reply** says it is the shop's AI assistant, that a person reviews every quote, and how to opt out.
- **Starting prices.** The model is told never to state one, and any reply of its own with a dollar amount is
  replaced in code. Code then adds a starting price from `src/config/pricing.ts` (`priceTextToSend` in
  `src/domain/pricing.ts`) once the item, quantity, method and design spot are known, again if it changes, and
  again if the customer asks. Jobs no rule covers get none: the owner prices them.
- **Name and email** are asked for in the conversation; the phone is the sender's number.
- **Pictures** the customer texts are copied from Twilio and put on the request's Files.
- **Product pictures.** Once the customer wants us to supply the garments, the AI's reply carries pictures of
  the S&S products we offer of that kind, in their color, with a numbered list (`src/server/products.ts`). The
  products are in `src/config/products.ts`: the owner picks them, and S&S supplies the photo, name, colors and
  stock. Nothing is shown twice, at most 10 pictures go out per request, and our cost is never texted. If S&S
  can't be reached the reply goes out without pictures. The rate card prices one style of each kind, so when
  the customer picks another one the owner prices it. The pick is added to the product on the request.
- **Mockups.** The model looks at each picture and says whether it is a logo or the customer's item
  (`src/server/ai/picture-reader.ts`). Once there is a logo and a known item, the AI's reply says a mockup is
  coming, and the picture is drawn and texted a minute or two later (`src/server/text-mockups.ts`). Shirts and
  hats in one order each get one. Without a color yet it uses white, or black for hats, and says so. A customer's own item needs a
  photo of it and a spot for the logo. Items we supply are drawn on the S&S photo of the product they picked,
  or of the first one listed for that kind. It is redrawn when the customer changes something or sends another
  logo, up to 6 per request. If it can't be drawn, the customer is told a proof will come from the team and
  the owner is texted. It is not sent if someone has taken over, but it is still saved on the request.
- **The owner takes over** by replying in the Texts tab: the AI pauses for that customer. "Turn AI back on"
  resumes and answers a waiting text. "Let the AI take a new quote" starts a fresh request for a number.
  The open conversation refreshes every few seconds.
- **Owner texts:** one when a text quote starts (with a link to watch it), one when it is ready for
  approval, and one if the AI fails or stops. Single texts during an AI conversation are not forwarded.
- **Limits:** 40 messages per request, 60 AI replies per number per day, 1,000 per day in all. Past a
  limit the AI pauses and the owner is texted.
- The reply is written after Twilio gets its answer (`after()` in `src/app/api/twilio/sms/route.ts`), so
  Twilio never times out waiting for the model.
