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
| A chat finishes with a new quote | "New quote waiting" + back office link | Owner |
| A quote or invoice is paid through Stripe | "Paid: ..." + link (not for payments staff record themselves) | Owner |
| A customer texts the shop | "Text from ..." + link to answer it | Owner |

Customer texts land in the **Texts** tab, one conversation per number, matched to the customer's newest
request and invoice by phone. Staff reply there.

Code: `src/server/twilio.ts` (API and signature check), `src/server/texting.ts` (rules),
`src/server/sms-db.ts` (storage), `src/app/api/twilio/sms/route.ts` (incoming texts),
`src/app/admin/texts/` (Texts tab).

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
