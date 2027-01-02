import "server-only";

import type { ApprovedLine, QuoteLine } from "@/domain/quote-lines";

import { Pool } from "pg";

import type { PriceEstimate } from "@/domain/pricing";
import type { ProjectBrief } from "@/domain/project";

import type { CustomerContact } from "./ai/intake-agent";

/**
 * Postgres storage (DATABASE_URL), the same database locally and when hosted.
 *
 *   quotes          one row per chat: customer, job details, estimate, status
 *   quote_files     the logo and AI preview images for a chat, stored as bytes
 *   garment_orders  the blank-garment order a quote would need. Nothing is
 *                   sent to a distributor yet: rows stay "draft-not-sent".
 *   rate_limits     request counters shared by every server instance
 *   customers, invoices, invoice_emails, stripe_events, email_intake_state
 *   sms_messages, sms_opt_outs   texting (queries in sms-db.ts)
 *                   invoicing (queries in invoice-db.ts)
 *
 * Images live in the database to avoid a separate storage service. That is
 * fine at low volume; move them to object storage if the table grows large.
 */

export type QuoteStatus = "in-progress" | "awaiting-approval" | "approved" | "paid" | "rejected";
export const QUOTE_STATUSES = ["awaiting-approval", "in-progress", "approved", "paid", "rejected"] as const;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS quotes (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL,
  customer_name TEXT,
  customer_email TEXT,
  customer_phone TEXT,
  product TEXT,
  product_category TEXT,
  garment_color TEXT,
  quantity INTEGER,
  size_breakdown TEXT,
  decoration_method TEXT,
  placement TEXT,
  artwork TEXT,
  requested_date TEXT,
  destination_zip TEXT,
  special_requirements TEXT,
  conversation TEXT,
  suggested_style TEXT,
  per_piece_low DOUBLE PRECISION,
  per_piece_high DOUBLE PRECISION,
  total_low DOUBLE PRECISION,
  total_high DOUBLE PRECISION,
  setup_fee DOUBLE PRECISION,
  rush_percent DOUBLE PRECISION,
  final_per_piece DOUBLE PRECISION,
  final_setup_fee DOUBLE PRECISION,
  final_total DOUBLE PRECISION,
  decided_at TIMESTAMPTZ,
  notified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS quotes_status ON quotes (status, updated_at DESC);
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS garment_source TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS transcript JSONB;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS other_charges DOUBLE PRECISION;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS public_token TEXT UNIQUE;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS amount_paid DOUBLE PRECISION;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS paid_note TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS payment_link_sent_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS follow_up_sms TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS follow_up_subject TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS follow_up_body TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS follow_up_stage TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS follow_up_at TIMESTAMPTZ;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS company_name TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS billing_line1 TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS billing_line2 TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS billing_city TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS billing_state TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS billing_zip TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS customer_accepted_at TIMESTAMPTZ;
-- Set by the agent API (src/app/api/quotes). source is 'agent' for a quote the agent created.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS agent_notes TEXT;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS proposed_per_piece DOUBLE PRECISION;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS proposed_setup_fee DOUBLE PRECISION;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS proposed_other_charges DOUBLE PRECISION;
-- The path of the artwork image the assistant attached (/api/uploads/<id>/<name>). Null for none.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS artwork_path TEXT;
-- Only on a quote with two or more items (see src/domain/quote-lines.ts): the lines as requested and
-- priced by the assistant, and the lines as the owner approved them. Null on a one-item quote.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS line_items JSONB;
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS final_items JSONB;
-- The sales tax inside other_charges, so pages can show it apart from shipping. Null on older quotes.
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sales_tax DOUBLE PRECISION;
-- Images uploaded through the agent API. Kept for good: nothing deletes them, so their links never expire.
CREATE TABLE IF NOT EXISTS uploads (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  bytes BYTEA NOT NULL
);
-- Files staff attach to an invoice, a quote or a customer: artwork, proofs, embroidery and vector files.
CREATE TABLE IF NOT EXISTS attachments (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  owner_type TEXT NOT NULL CHECK (owner_type IN ('invoice', 'quote', 'customer')),
  owner_id UUID NOT NULL,
  file_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  bytes BYTEA NOT NULL,
  -- Only for a quote's images: shown on the customer's quote page.
  customer_can_see BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS attachments_owner ON attachments (owner_type, owner_id, created_at);
-- A design can be kept in the digitizing library alone, with no customer, so databases made before that need the owner check widened, once.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'attachments'::regclass AND conname = 'attachments_owner_type_check' AND pg_get_constraintdef(oid) LIKE '%library%') THEN
    ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_owner_type_check;
    ALTER TABLE attachments ADD CONSTRAINT attachments_owner_type_check CHECK (owner_type IN ('invoice', 'quote', 'customer', 'library'));
  END IF;
END $$;
-- A file on its way in, sent in parts because the host refuses large requests. The rows go once the file is
-- put together as an attachment with the same id; ones never finished are cleared after a day.
CREATE TABLE IF NOT EXISTS attachment_uploads (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  owner_type TEXT NOT NULL,
  owner_id UUID NOT NULL,
  file_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  customer_can_see BOOLEAN NOT NULL
);
CREATE TABLE IF NOT EXISTS attachment_upload_parts (
  upload_id UUID NOT NULL REFERENCES attachment_uploads (id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  bytes BYTEA NOT NULL,
  PRIMARY KEY (upload_id, part)
);
CREATE TABLE IF NOT EXISTS quote_files (
  quote_id UUID NOT NULL REFERENCES quotes (id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (quote_id, file_name)
);
CREATE TABLE IF NOT EXISTS garment_orders (
  quote_id UUID PRIMARY KEY REFERENCES quotes (id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  distributor TEXT,
  style TEXT,
  color TEXT,
  quantity INTEGER,
  size_breakdown TEXT,
  distributor_order_ref TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS reviews (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  period_days INTEGER NOT NULL,
  chats_reviewed INTEGER NOT NULL,
  summary TEXT NOT NULL,
  findings JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS review_suggestions (
  id BIGSERIAL PRIMARY KEY,
  review_id BIGINT NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  guidance TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  decided_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  key TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (bucket, key, window_start)
);
-- One row per call to OpenAI. quote_id has no foreign key on purpose: the spend stays on record when a
-- request is deleted.
CREATE TABLE IF NOT EXISTS api_usage (
  id BIGSERIAL PRIMARY KEY,
  quote_id UUID,
  kind TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  image_input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS api_usage_quote ON api_usage (quote_id);
CREATE INDEX IF NOT EXISTS api_usage_created ON api_usage (created_at);
-- Invoicing. Money is whole cents. See src/server/invoice-db.ts for the queries.
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  name TEXT,
  company TEXT,
  email TEXT,
  phone TEXT,
  stripe_customer_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_email ON customers (lower(email)) WHERE email IS NOT NULL;
-- The customer's billing address (US). Each part is optional.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS address_line1 TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS address_line2 TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS postal_code TEXT;
-- Instagram username, without the @.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS instagram TEXT;
-- Staff's choice of which customer a text conversation belongs to. See customer-links.ts.
CREATE TABLE IF NOT EXISTS customer_phones (
  phone TEXT PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_phones_customer ON customer_phones (customer_id);
CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY,
  number BIGSERIAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'draft',
  source TEXT NOT NULL,
  customer_id UUID REFERENCES customers (id),
  quote_id UUID REFERENCES quotes (id) ON DELETE SET NULL,
  email_thread_id TEXT UNIQUE,
  email_kind TEXT,
  needs_review BOOLEAN NOT NULL DEFAULT false,
  reviewed_at TIMESTAMPTZ,
  email_after_finalize_at TIMESTAMPTZ,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  fulfillment TEXT,
  deadline TEXT,
  decoration TEXT,
  notes TEXT,
  tax_treatment TEXT,
  tax_cents INTEGER,
  due_days INTEGER,
  total_cents INTEGER,
  finalizing_at TIMESTAMPTZ,
  stripe_invoice_id TEXT UNIQUE,
  stripe_content_hash TEXT,
  stripe_url TEXT,
  stripe_status TEXT,
  finalized_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  paid_at TIMESTAMPTZ,
  voided_at TIMESTAMPTZ,
  amount_paid_cents INTEGER
);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS paid_note TEXT;
-- Payments staff recorded on an invoice: a deposit, the rest, or the whole amount, and how each came in.
-- Stripe holds the amounts (see recordPayment in invoicing.ts); these rows say how and when, for staff and the receipt.
CREATE TABLE IF NOT EXISTS invoice_payments (
  id UUID PRIMARY KEY,
  invoice_id UUID NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL,
  note TEXT
);
CREATE INDEX IF NOT EXISTS invoice_payments_invoice ON invoice_payments (invoice_id, created_at);
-- The Stripe payment record behind a deposit, for looking it up in Stripe.
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS stripe_payment_record TEXT;
-- One row per payment staff record (a deposit, the rest, or the whole amount), written before Stripe is
-- called and keyed by the id made when the Payment form was shown. A double click, two tabs sending the
-- same form, a lost answer and a retry all land on this one row, so Stripe gets one payment record at
-- most. A payment Stripe has not confirmed stays 'pending' and blocks new payments on its invoice until
-- staff finish it or set it aside ('set_aside': its Stripe record, if any, stays in Stripe, unattached).
-- claimed_until is a short lease: while it is in the future one request is talking to Stripe about it.
CREATE TABLE IF NOT EXISTS invoice_payment_operations (
  key UUID PRIMARY KEY,
  invoice_id UUID NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  stripe_invoice_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('part', 'full')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL,
  note TEXT,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done', 'set_aside')),
  stripe_payment_record TEXT,
  claimed_until TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS invoice_payment_operations_one_pending ON invoice_payment_operations (invoice_id) WHERE state = 'pending';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS stripe_pdf_url TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS stripe_number TEXT;
-- Counts Stripe drafts thrown away for this invoice, so the next try uses fresh idempotency keys instead
-- of getting Stripe's saved answer for the deleted draft.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS stripe_attempt INTEGER NOT NULL DEFAULT 0;
-- The number whose text conversation a draft was read from ("@invoice" in a reply). One draft at a time
-- per number, so asking twice opens the same one.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS text_phone TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_terms TEXT;
-- The customer's link to their finished invoice (/i/<token>): long and random, like a quote's public_token.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS public_token TEXT UNIQUE;
-- Invoice Fly's Invoice Details: a headline printed under the title, and the customer's PO number.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS headline TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS po_number TEXT;
-- Edit on a finalized, unpaid invoice makes a revision: a draft copy pointing at the original. Stripe
-- can't change a finalized invoice's lines, so finalizing the revision voids the original in Stripe and
-- makes a new Stripe invoice; the customer's link moves to the revision. One revision draft at a time.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS revises_id UUID REFERENCES invoices (id);
-- The trash can on the Invoices list. A finalized invoice can't be deleted in Stripe, so ours is hidden,
-- not removed: Stripe keeps its record, payments stay recorded, and it can be restored.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_revision_draft ON invoices (revises_id) WHERE revises_id IS NOT NULL AND status = 'draft';
-- How every invoice looks (the Customize screen): one row. look holds the business details, terms,
-- color, sizes and spacing (src/domain/invoice-look.ts); the logo is stored as bytes, PNG or JPEG.
CREATE TABLE IF NOT EXISTS invoice_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  look JSONB NOT NULL DEFAULT '{}'::jsonb,
  logo BYTEA,
  logo_type TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_draft_per_text_phone ON invoices (text_phone) WHERE text_phone IS NOT NULL AND status = 'draft';
-- Texts sent and received through Twilio. phone is the customer's number in +1 form. Each Twilio
-- message id is kept once, so a replayed incoming text is not recorded twice.
CREATE TABLE IF NOT EXISTS sms_messages (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  direction TEXT NOT NULL,
  phone TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL,
  quote_id UUID,
  invoice_id UUID,
  twilio_sid TEXT UNIQUE,
  status TEXT,
  error_code TEXT,
  media_count INTEGER NOT NULL DEFAULT 0,
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS sms_messages_phone ON sms_messages (phone, created_at DESC);
-- Pictures customers text in, copied from Twilio so staff can see them in the Texts tab.
CREATE TABLE IF NOT EXISTS sms_media (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  message_sid TEXT NOT NULL,
  media_sid TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  bytes BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS sms_media_message ON sms_media (message_sid);
-- The AI quote agent on the text line: one current request per phone number.
CREATE TABLE IF NOT EXISTS sms_agent_sessions (
  phone TEXT PRIMARY KEY,
  quote_id UUID NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Texts before this one belong to earlier conversations and are not shown to the AI.
  first_message_id BIGINT NOT NULL,
  ai_on BOOLEAN NOT NULL DEFAULT true,
  paused_reason TEXT,
  -- Set while a reply is being written, so two texts in a row get one reply at a time.
  busy_until TIMESTAMPTZ
);
-- Set once the pictures on an incoming text were copied, so they are fetched only once.
ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS media_saved_at TIMESTAMPTZ;
-- What a texted picture shows (logo, item or other), and when the AI finished looking at a text's pictures.
ALTER TABLE sms_media ADD COLUMN IF NOT EXISTS picture_kind TEXT;
ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS media_read_at TIMESTAMPTZ;
-- Mockups by text: the ones waiting to be drawn, the ones already asked for, and a hold while one is drawn.
ALTER TABLE sms_agent_sessions ADD COLUMN IF NOT EXISTS mockup_wanted JSONB;
ALTER TABLE sms_agent_sessions ADD COLUMN IF NOT EXISTS mockups_done JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE sms_agent_sessions ADD COLUMN IF NOT EXISTS mockup_busy_until TIMESTAMPTZ;
-- The S&S products whose pictures the customer was sent for this request, as "product:color".
ALTER TABLE sms_agent_sessions ADD COLUMN IF NOT EXISTS products_shown JSONB NOT NULL DEFAULT '[]'::jsonb;
-- Addresses (/api/uploads/...) of the pictures staff sent with an outgoing text.
ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS sent_media TEXT[];
-- The name of the person who wrote an outgoing text. Null for texts the site, the AI or the assistant sent.
ALTER TABLE sms_messages ADD COLUMN IF NOT EXISTS sent_by TEXT;
-- Back office logins. The owner is not here: they use ADMIN_PASSWORD. See staff-db.ts.
CREATE TABLE IF NOT EXISTS staff (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('front-office', 'production')),
  active BOOLEAN NOT NULL DEFAULT true,
  password_hash TEXT,
  setup_token_hash TEXT UNIQUE,
  setup_expires_at TIMESTAMPTZ,
  last_sign_in_at TIMESTAMPTZ
);
-- Where a digitizer is told about new work.
ALTER TABLE staff ADD COLUMN IF NOT EXISTS email TEXT;
-- The digitizer, marketing and integrator roles came later, so databases made before them need their role check widened, once.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'staff'::regclass AND conname = 'staff_role_check' AND pg_get_constraintdef(oid) LIKE '%integrator%') THEN
    ALTER TABLE staff DROP CONSTRAINT IF EXISTS staff_role_check;
    ALTER TABLE staff ADD CONSTRAINT staff_role_check CHECK (role IN ('integrator', 'front-office', 'production', 'digitizer', 'marketing'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash TEXT PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_sessions_staff ON staff_sessions (staff_id);
-- Internal notes on text conversations and who is tagged in them (team-notes.ts). Never sent to customers.
-- author, person and done_by are a staff id, or 'owner'.
CREATE TABLE IF NOT EXISTS text_notes (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  phone TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  author_name TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS text_notes_phone ON text_notes (phone, created_at);
CREATE TABLE IF NOT EXISTS text_tags (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  person TEXT NOT NULL,
  note_id BIGINT NOT NULL REFERENCES text_notes (id) ON DELETE CASCADE,
  tagged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at TIMESTAMPTZ,
  done_at TIMESTAMPTZ,
  done_by TEXT,
  done_by_name TEXT
);
-- One open tag per person and conversation. Production staff can open a conversation only while they have one.
CREATE UNIQUE INDEX IF NOT EXISTS text_tags_open ON text_tags (phone, person) WHERE done_at IS NULL;
CREATE INDEX IF NOT EXISTS text_tags_person ON text_tags (person, done_at);
-- Messages between people on the team (team-messages.ts). Never sent to customers or shown to the AI.
-- person, author and created_by are a staff id, or 'owner'. 'shop' is the one conversation everyone in the shop is in.
CREATE TABLE IF NOT EXISTS team_threads (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('shop', 'direct', 'group')),
  name TEXT,
  -- Both people of a one-on-one, in a fixed order, so a pair has only one.
  direct_key TEXT UNIQUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS team_threads_one_shop ON team_threads (kind) WHERE kind = 'shop';
INSERT INTO team_threads (kind, created_by) VALUES ('shop', 'owner') ON CONFLICT DO NOTHING;
-- Who is in a one-on-one or group, and when each person last read any conversation, the whole shop's included.
CREATE TABLE IF NOT EXISTS team_members (
  thread_id BIGINT NOT NULL REFERENCES team_threads (id) ON DELETE CASCADE,
  person TEXT NOT NULL,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  PRIMARY KEY (thread_id, person)
);
CREATE INDEX IF NOT EXISTS team_members_person ON team_members (person);
CREATE TABLE IF NOT EXISTS team_messages (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES team_threads (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  author TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS team_messages_thread ON team_messages (thread_id, id);
-- Numbers that replied STOP. Nothing is texted to them until they reply START.
CREATE TABLE IF NOT EXISTS sms_opt_outs (
  phone TEXT PRIMARY KEY,
  opted_out_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One live invoice per approved quote, so a double click cannot make two.
-- One live invoice per quote. A revision draft is left out: it only goes live once the original is void.
CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_per_quote_v2 ON invoices (quote_id)
  WHERE quote_id IS NOT NULL AND status <> 'void' AND NOT (status = 'draft' AND revises_id IS NOT NULL);
DROP INDEX IF EXISTS invoices_one_per_quote;
CREATE INDEX IF NOT EXISTS invoices_updated ON invoices (updated_at DESC);
-- Every email the intake has handled. The message id is the key, so a replay is ignored. The row
-- outlives a deleted draft (invoice_id goes null) so the same email cannot bring the draft back.
CREATE TABLE IF NOT EXISTS invoice_emails (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  invoice_id UUID REFERENCES invoices (id) ON DELETE SET NULL,
  from_name TEXT,
  from_email TEXT,
  subject TEXT,
  body TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  kind TEXT,
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_emails_invoice ON invoice_emails (invoice_id, received_at);
-- Stripe events already handled, by event id, so a replayed event does nothing.
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- One row: when the email intake was first turned on (older mail is never read) and how the last run went.
CREATE TABLE IF NOT EXISTS email_intake_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  started_at TIMESTAMPTZ NOT NULL,
  last_run_at TIMESTAMPTZ,
  last_result TEXT
);
-- Production (production-db.ts): an approved or paid quote becomes one job. department and assignee_id
-- start as suggestions; confirmed_at is set when staff confirm them. The check columns are marked by hand
-- until purchasing and proofs are in the system.
CREATE TABLE IF NOT EXISTS jobs (
  id UUID PRIMARY KEY,
  quote_id UUID NOT NULL UNIQUE REFERENCES quotes (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  department TEXT CHECK (department IN ('embroidery', 'dtf', 'screen-print')),
  assignee_id UUID REFERENCES staff (id) ON DELETE SET NULL,
  confirmed_at TIMESTAMPTZ,
  confirmed_by TEXT,
  garments_ordered_at TIMESTAMPTZ,
  garments_received_at TIMESTAMPTZ,
  proof_approved_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  done_at TIMESTAMPTZ,
  done_by TEXT
);
CREATE INDEX IF NOT EXISTS jobs_open ON jobs (done_at, department);
-- Production choices the owner hasn't settled, one row per setting (see src/domain/production.ts).
CREATE TABLE IF NOT EXISTS production_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Digitizing (digitizing-db.ts): one logo to turn into a DST. title, placement, garment, size and
-- instructions are what the digitizer reads, so no price or customer contact goes in them. auto marks an
-- order made from a job that nobody has touched yet: it goes away again if the job stops needing it.
CREATE TABLE IF NOT EXISTS digitizing_orders (
  id UUID PRIMARY KEY,
  number BIGSERIAL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'sent', 'review', 'revision', 'approved', 'cancelled')),
  auto BOOLEAN NOT NULL DEFAULT false,
  quote_id UUID REFERENCES quotes (id) ON DELETE SET NULL,
  customer_id UUID REFERENCES customers (id) ON DELETE SET NULL,
  digitizer_id UUID REFERENCES staff (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  placement TEXT,
  garment TEXT,
  width_in DOUBLE PRECISION,
  height_in DOUBLE PRECISION,
  due DATE,
  instructions TEXT,
  sent_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS digitizing_orders_status ON digitizing_orders (status, updated_at DESC);
CREATE INDEX IF NOT EXISTS digitizing_orders_quote ON digitizing_orders (quote_id);
CREATE UNIQUE INDEX IF NOT EXISTS digitizing_orders_one_auto ON digitizing_orders (quote_id) WHERE auto;
-- The artwork sent to the digitizer (version is null) and every version of the design they sent back.
CREATE TABLE IF NOT EXISTS digitizing_files (
  id UUID PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES digitizing_orders (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER,
  file_name TEXT NOT NULL,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  bytes BYTEA NOT NULL
);
CREATE INDEX IF NOT EXISTS digitizing_files_order ON digitizing_files (order_id, version, created_at);
-- A file for a digitizing order on its way in, sent in parts because the host refuses large requests. Kept
-- apart from attachment_uploads so neither can be finished as the other. The rows go when the upload is
-- finished, and the file takes the upload's id; ones never finished are cleared after a day. started_by is
-- the staff id, or 'owner'.
CREATE TABLE IF NOT EXISTS digitizing_uploads (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  order_id UUID NOT NULL REFERENCES digitizing_orders (id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('artwork', 'design')),
  started_by TEXT NOT NULL,
  file_name TEXT NOT NULL,
  size INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS digitizing_upload_parts (
  upload_id UUID NOT NULL REFERENCES digitizing_uploads (id) ON DELETE CASCADE,
  part INTEGER NOT NULL,
  bytes BYTEA NOT NULL,
  PRIMARY KEY (upload_id, part)
);
-- What happened on an order, with the notes both sides wrote. The digitizer reads these.
CREATE TABLE IF NOT EXISTS digitizing_events (
  id BIGSERIAL PRIMARY KEY,
  order_id UUID NOT NULL REFERENCES digitizing_orders (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind TEXT NOT NULL,
  version INTEGER,
  author_name TEXT NOT NULL,
  body TEXT
);
CREATE INDEX IF NOT EXISTS digitizing_events_order ON digitizing_events (order_id, id);
-- What was read from a DST, kept so the design library doesn't read the file again. stitches is null for a
-- file that could not be read.
CREATE TABLE IF NOT EXISTS design_facts (
  attachment_id UUID PRIMARY KEY REFERENCES attachments (id) ON DELETE CASCADE,
  stitches INTEGER,
  colors INTEGER,
  width_mm DOUBLE PRECISION,
  height_mm DOUBLE PRECISION
);
-- Marketing videos (marketing-db.ts). month is the first day of the month a video is planned for, null for
-- older posts. posted_on is only set while the status is posted.
CREATE TABLE IF NOT EXISTS marketing_videos (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL,
  title TEXT NOT NULL,
  link TEXT,
  status TEXT NOT NULL DEFAULT 'not-started' CHECK (status IN ('not-started', 'filming', 'editing', 'scheduled', 'posted')),
  month DATE,
  posted_on DATE CHECK (posted_on IS NULL OR status = 'posted'),
  styles TEXT[] NOT NULL DEFAULT '{}',
  people TEXT[] NOT NULL DEFAULT '{}',
  platforms TEXT[] NOT NULL DEFAULT '{}',
  caption TEXT,
  on_screen TEXT
);
ALTER TABLE marketing_videos ADD COLUMN IF NOT EXISTS due DATE;
ALTER TABLE marketing_videos ADD COLUMN IF NOT EXISTS assigned_to TEXT;
-- When the video entered its stage. stage_exact is false when it was already there before that was recorded
-- (imported, or older than these columns): then it has been there at least since stage_since.
ALTER TABLE marketing_videos ADD COLUMN IF NOT EXISTS stage_since TIMESTAMPTZ;
UPDATE marketing_videos SET stage_since = updated_at WHERE stage_since IS NULL;
ALTER TABLE marketing_videos ALTER COLUMN stage_since SET DEFAULT now();
ALTER TABLE marketing_videos ADD COLUMN IF NOT EXISTS stage_exact BOOLEAN NOT NULL DEFAULT false;
-- The shop's TikTok sign-in (tiktok-connection.ts), one row while it is connected. tokens is encrypted. TikTok replaces the refresh token
-- each time it is used, so the newest has to be kept. No TikTok numbers are saved.
CREATE TABLE IF NOT EXISTS tiktok_connection (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  tokens TEXT NOT NULL,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  access_until TIMESTAMPTZ NOT NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- EOS tools for the owner and the Integrator (eos-db.ts). who, raised_by and updated_by are a staff id, or 'owner'.
CREATE TABLE IF NOT EXISTS eos_measurables (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  title TEXT NOT NULL,
  who TEXT NOT NULL,
  goal NUMERIC NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('at-least', 'at-most')),
  unit TEXT NOT NULL CHECK (unit IN ('number', 'dollars', 'percent')),
  position INTEGER NOT NULL DEFAULT 0,
  archived BOOLEAN NOT NULL DEFAULT false
);
-- One number per measurable per week. week is the Monday.
CREATE TABLE IF NOT EXISTS eos_scores (
  measurable_id UUID NOT NULL REFERENCES eos_measurables (id) ON DELETE CASCADE,
  week DATE NOT NULL CHECK (extract(isodow FROM week) = 1),
  value NUMERIC NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL,
  PRIMARY KEY (measurable_id, week)
);
CREATE TABLE IF NOT EXISTS eos_rocks (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  title TEXT NOT NULL,
  details TEXT,
  who TEXT NOT NULL,
  quarter TEXT NOT NULL CHECK (quarter ~ '^[0-9]{4}-Q[1-4]$'),
  company BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'on-track' CHECK (status IN ('on-track', 'off-track', 'done', 'not-done'))
);
CREATE INDEX IF NOT EXISTS eos_rocks_quarter ON eos_rocks (quarter);
CREATE TABLE IF NOT EXISTS eos_issues (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raised_by TEXT NOT NULL,
  title TEXT NOT NULL,
  details TEXT,
  list TEXT NOT NULL DEFAULT 'short-term' CHECK (list IN ('short-term', 'long-term')),
  top_rank SMALLINT CHECK (top_rank BETWEEN 1 AND 3),
  solved_on DATE,
  solution TEXT
);
CREATE TABLE IF NOT EXISTS eos_todos (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  title TEXT NOT NULL,
  who TEXT NOT NULL,
  due DATE NOT NULL,
  done_on DATE,
  issue_id UUID REFERENCES eos_issues (id) ON DELETE SET NULL
);
-- A finished Level 10 meeting. ratings maps a person (staff id or 'owner') to their 1-10 rating.
CREATE TABLE IF NOT EXISTS eos_meetings (
  id UUID PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT NOT NULL,
  held_on DATE NOT NULL,
  headlines TEXT,
  ratings JSONB NOT NULL DEFAULT '{}'
);
-- Which EOS tools each Integrator may open, chosen by the owner. No row means DEFAULT_INTEGRATOR_TOOLS (src/domain/eos.ts).
CREATE TABLE IF NOT EXISTS eos_access (
  staff_id UUID PRIMARY KEY REFERENCES staff (id) ON DELETE CASCADE,
  tools TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The V/TO, one row per section.
CREATE TABLE IF NOT EXISTS eos_vto (
  key TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL
);
-- The Accountability Chart. person is a name as typed, so seats can name anyone, with or without a login.
CREATE TABLE IF NOT EXISTS eos_seats (
  id UUID PRIMARY KEY,
  title TEXT NOT NULL,
  person TEXT NOT NULL DEFAULT '',
  duties TEXT NOT NULL DEFAULT '',
  parent_id UUID REFERENCES eos_seats (id) ON DELETE SET NULL,
  position INTEGER NOT NULL DEFAULT 0
);
-- In-house inventory (inventory-db.ts): what is on the shop's own shelves, counted by hand. Supplier stock
-- (S&S) is never stored here. One row is one style, color and size in one place, like a line of the paper
-- count sheet. Rows are never deleted: removed_at hides one, and inventory_changes keeps every count.
CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY,
  category TEXT NOT NULL,
  style TEXT,
  brand TEXT,
  color TEXT NOT NULL,
  size TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty >= 0),
  condition TEXT NOT NULL DEFAULT 'new' CHECK (condition IN ('new', 'washed', 'damaged', 'unknown')),
  location TEXT,
  use_for TEXT,
  notes TEXT,
  flagged BOOLEAN NOT NULL DEFAULT false,
  counted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  counted_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS inventory_items_active ON inventory_items (removed_at, location);
-- "unknown" (condition not recorded on the sheet) came later, so tables made before it need their condition
-- check widened, once. Existing rows keep their condition.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'inventory_items'::regclass AND conname = 'inventory_items_condition_check' AND pg_get_constraintdef(oid) LIKE '%unknown%') THEN
    ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_condition_check;
    ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_condition_check CHECK (condition IN ('new', 'washed', 'damaged', 'unknown'));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS inventory_changes (
  id UUID PRIMARY KEY,
  item_id UUID NOT NULL REFERENCES inventory_items (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('added', 'recounted', 'used', 'received', 'edited', 'removed', 'restored')),
  qty_before INTEGER,
  qty_after INTEGER NOT NULL,
  note TEXT,
  changed_by TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_changes_item ON inventory_changes (item_id, changed_at);
-- CSV imports of count sheets (inventory-import-db.ts). A preview is stored first; only its ready rows are
-- saved, all in one transaction, and a file can be saved once. Rows keep the import and their source
-- (photo and row of the sheet), and a source can be on one row only, so no sheet line is entered twice.
CREATE TABLE IF NOT EXISTS inventory_imports (
  id UUID PRIMARY KEY,
  file_name TEXT,
  file_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'previewed' CHECK (status IN ('previewed', 'saved', 'discarded', 'undone')),
  rows JSONB NOT NULL,
  ready_rows INTEGER NOT NULL,
  ready_pieces INTEGER NOT NULL,
  held_rows INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  saved_by TEXT,
  saved_at TIMESTAMPTZ,
  undone_by TEXT,
  undone_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS inventory_imports_saved_once ON inventory_imports (file_hash) WHERE status = 'saved';
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS import_id UUID REFERENCES inventory_imports (id);
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS source_ref TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_source_ref ON inventory_items (lower(source_ref)) WHERE source_ref IS NOT NULL;
-- Each person's own order for the back office sidebar (nav-preferences.ts): a list of section names. Only
-- the order: which items they see still comes from their role. person is a staff id, or 'owner'.
CREATE TABLE IF NOT EXISTS nav_preferences (
  person TEXT PRIMARY KEY,
  sections JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Each person's chosen back office look (view-preferences.ts). Only people who picked something other than
-- the default have a row. person is a staff id, or 'owner'.
CREATE TABLE IF NOT EXISTS view_preferences (
  person TEXT PRIMARY KEY,
  view TEXT NOT NULL CHECK (view IN ('deco')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

// One pool and one schema check per server process, kept across hot reloads in development.
const globalStore = globalThis as typeof globalThis & { sdePool?: Pool; sdeSchemaReady?: Promise<void> };

function sslOption(connectionString: string): boolean | { rejectUnauthorized: false } {
  const host = new URL(connectionString).hostname;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
  // DATABASE_SSL=no-verify keeps the connection encrypted but stops checking the server's
  // certificate. Use it only if the host's certificate cannot be verified, and know the risk.
  return process.env.DATABASE_SSL === "no-verify" ? { rejectUnauthorized: false } : true;
}

/** The shared connection pool, with the schema in place. For the other files in src/server/. */
export async function pool(): Promise<Pool> {
  if (!globalStore.sdePool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    globalStore.sdePool = new Pool({
      connectionString,
      ssl: sslOption(connectionString),
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  const database = globalStore.sdePool;
  globalStore.sdeSchemaReady ??= database.query(SCHEMA).then(
    () => undefined,
    (error: unknown) => {
      globalStore.sdeSchemaReady = undefined; // try again on the next request
      throw error;
    },
  );
  await globalStore.sdeSchemaReady;
  return database;
}

// ---------------------------------------------------------------------------
// Written by the chat
// ---------------------------------------------------------------------------

export interface QuoteRecord {
  conversationId: string;
  status: Extract<QuoteStatus, "in-progress" | "awaiting-approval">;
  contact: CustomerContact;
  brief: ProjectBrief;
  productCategory: string | null;
  garmentColor: string | null;
  /** "customer-supplied" or "we-supply". */
  garmentSource: string | null;
  sizeBreakdown: string | null;
  estimate: PriceEstimate | null;
  /** The whole conversation so far, both sides, oldest first. */
  transcript: TranscriptTurn[];
}

export interface TranscriptTurn {
  role: "user" | "assistant";
  content: string;
}

/** Creates or updates the chat's quote row. An owner decision (approved / paid / rejected) is never overwritten. */
export async function saveQuote(record: QuoteRecord): Promise<void> {
  const database = await pool();
  const { brief, contact, estimate } = record;

  await database.query(
    `INSERT INTO quotes (
       id, status, customer_name, customer_email, customer_phone,
       product, product_category, garment_color, quantity, size_breakdown, decoration_method,
       placement, artwork, requested_date, destination_zip, special_requirements, conversation,
       suggested_style, per_piece_low, per_piece_high, total_low, total_high, setup_fee, rush_percent,
       garment_source, transcript
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb)
     ON CONFLICT (id) DO UPDATE SET
       updated_at = now(),
       status = CASE WHEN quotes.status IN ('approved', 'paid', 'rejected') THEN quotes.status ELSE excluded.status END,
       customer_name = excluded.customer_name,
       customer_email = excluded.customer_email,
       customer_phone = excluded.customer_phone,
       product = excluded.product,
       product_category = excluded.product_category,
       garment_color = excluded.garment_color,
       quantity = excluded.quantity,
       size_breakdown = excluded.size_breakdown,
       decoration_method = excluded.decoration_method,
       placement = excluded.placement,
       artwork = excluded.artwork,
       requested_date = excluded.requested_date,
       destination_zip = excluded.destination_zip,
       special_requirements = excluded.special_requirements,
       conversation = excluded.conversation,
       suggested_style = excluded.suggested_style,
       per_piece_low = excluded.per_piece_low,
       per_piece_high = excluded.per_piece_high,
       total_low = excluded.total_low,
       total_high = excluded.total_high,
       setup_fee = excluded.setup_fee,
       rush_percent = excluded.rush_percent,
       garment_source = excluded.garment_source,
       transcript = excluded.transcript`,
    [
      record.conversationId,
      record.status,
      contact.name,
      contact.email,
      contact.phone,
      brief.product,
      record.productCategory,
      record.garmentColor,
      brief.quantity,
      record.sizeBreakdown,
      brief.decorationMethod,
      brief.placement,
      brief.artwork,
      brief.requestedDate,
      brief.destinationZip,
      brief.specialRequirements,
      brief.description,
      estimate?.suggestedStyle ?? null,
      estimate?.perPieceLow ?? null,
      estimate?.perPieceHigh ?? null,
      estimate?.totalLow ?? null,
      estimate?.totalHigh ?? null,
      estimate?.setupFee ?? null,
      estimate?.rushPercent ?? null,
      record.garmentSource,
      JSON.stringify(record.transcript),
    ],
  );

  // No blank-garment order when the customer brings their own items.
  if (record.status === "awaiting-approval" && record.garmentSource !== "customer-supplied") {
    // The blank-garment order this quote would need. Nothing is sent anywhere.
    await database.query(
      `INSERT INTO garment_orders (quote_id, status, style, color, quantity, size_breakdown)
       VALUES ($1, 'draft-not-sent', $2, $3, $4, $5)
       ON CONFLICT (quote_id) DO UPDATE SET
         style = excluded.style, color = excluded.color, quantity = excluded.quantity,
         size_breakdown = excluded.size_breakdown, updated_at = now()
       WHERE garment_orders.status = 'draft-not-sent'`,
      [record.conversationId, estimate?.suggestedStyle ?? null, record.garmentColor, brief.quantity, record.sizeBreakdown],
    );
  }
}

export async function quoteExists(id: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM quotes WHERE id = $1", [id]);
  return result.rowCount === 1;
}

export async function countMockups(quoteId: string): Promise<number> {
  const result = await (await pool()).query<{ total: number }>(
    "SELECT count(*)::int AS total FROM quote_files WHERE quote_id = $1 AND kind = 'mockup'",
    [quoteId],
  );
  return result.rows[0]?.total ?? 0;
}

/** Stores the customer's logo and item photo (replacing any earlier ones) and adds the new preview. */
export async function saveMockupFiles(quoteId: string, logoPng: Buffer, mockupJpeg: Buffer, itemJpeg: Buffer | null): Promise<void> {
  const database = await pool();
  if (itemJpeg !== null) {
    await database.query(
      `INSERT INTO quote_files (quote_id, file_name, kind, content_type, bytes) VALUES ($1, 'item-photo.jpg', 'item', 'image/jpeg', $2)
       ON CONFLICT (quote_id, file_name) DO UPDATE SET bytes = excluded.bytes, created_at = now()`,
      [quoteId, itemJpeg],
    );
  }
  await database.query(
    `INSERT INTO quote_files (quote_id, file_name, kind, content_type, bytes) VALUES ($1, 'logo.png', 'logo', 'image/png', $2)
     ON CONFLICT (quote_id, file_name) DO UPDATE SET bytes = excluded.bytes, created_at = now()`,
    [quoteId, logoPng],
  );
  await addMockupFile(quoteId, mockupJpeg);
}

/** Adds one preview to a request, numbered after the ones it has. */
export async function addMockupFile(quoteId: string, mockupJpeg: Buffer): Promise<void> {
  await (await pool()).query(
    `INSERT INTO quote_files (quote_id, file_name, kind, content_type, bytes)
     SELECT $1, 'mockup-' || (count(*) + 1) || '.jpg', 'mockup', 'image/jpeg', $2
       FROM quote_files WHERE quote_id = $1 AND kind = 'mockup'`,
    [quoteId, mockupJpeg],
  );
}

/**
 * Counts one request against a shared limit and reports whether it is over.
 * Fixed windows: at most `limit` requests per `windowSeconds` for this bucket and key.
 */
export async function isOverRateLimit(bucket: string, key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const database = await pool();
  const result = await database.query<{ count: number }>(
    `INSERT INTO rate_limits (bucket, key, window_start, count)
     VALUES ($1, $2, to_timestamp(floor(extract(epoch FROM now()) / $3) * $3), 1)
     ON CONFLICT (bucket, key, window_start) DO UPDATE SET count = rate_limits.count + 1
     RETURNING count`,
    [bucket, key.slice(0, 100), windowSeconds],
  );
  // Occasionally clear out old counters.
  if (Math.random() < 0.01) {
    void database.query("DELETE FROM rate_limits WHERE window_start < now() - interval '2 days'").catch(() => undefined);
  }
  return (result.rows[0]?.count ?? 0) > limit;
}

// ---------------------------------------------------------------------------
// Back office reads and decisions. Callers must check the admin session first.
// ---------------------------------------------------------------------------

export interface QuoteRow {
  id: string;
  created_at: string;
  updated_at: string;
  status: QuoteStatus;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  product: string | null;
  product_category: string | null;
  garment_color: string | null;
  garment_source: string | null;
  quantity: number | null;
  size_breakdown: string | null;
  decoration_method: string | null;
  placement: string | null;
  artwork: string | null;
  requested_date: string | null;
  destination_zip: string | null;
  special_requirements: string | null;
  /** Only what the customer typed. Kept for quotes saved before full transcripts. */
  conversation: string | null;
  /** The whole conversation, both sides. Null on quotes saved before this was recorded. */
  transcript: TranscriptTurn[] | null;
  suggested_style: string | null;
  per_piece_low: number | null;
  per_piece_high: number | null;
  total_low: number | null;
  total_high: number | null;
  setup_fee: number | null;
  rush_percent: number | null;
  final_per_piece: number | null;
  final_setup_fee: number | null;
  final_total: number | null;
  /** Shipping, tax or anything else the owner added at approval. */
  other_charges: number | null;
  decided_at: string | null;
  notified_at: string | null;
  /** Unguessable id for the customer's quote page. Set at approval. */
  public_token: string | null;
  emailed_at: string | null;
  stripe_session_id: string | null;
  paid_at: string | null;
  amount_paid: number | null;
  /** Set when the owner marked the quote paid by hand: how the customer paid. Null for Stripe Checkout. */
  paid_note: string | null;
  /** Filled in by the customer when they approve the quote, before they can pay. */
  company_name: string | null;
  billing_line1: string | null;
  billing_line2: string | null;
  billing_city: string | null;
  billing_state: string | null;
  billing_zip: string | null;
  /** When the customer approved the quote and gave their billing details. */
  customer_accepted_at: string | null;
  /** When the owner released the payment link to the customer. Null means the customer cannot pay yet. */
  payment_link_sent_at: string | null;
  /** The latest follow-up message written for the owner to send, and the stage it was written for. */
  follow_up_sms: string | null;
  follow_up_subject: string | null;
  follow_up_body: string | null;
  follow_up_stage: string | null;
  follow_up_at: string | null;
  /** "agent" when the owner's AI assistant created this quote through the API. Null for the website chat. */
  source: string | null;
  /** Notes the assistant left for the owner. */
  agent_notes: string | null;
  /**
   * The price the assistant set, waiting for the owner. It fills in the approval form. A customer is
   * only ever charged the final_ price the owner approves.
   */
  proposed_per_piece: number | null;
  proposed_setup_fee: number | null;
  proposed_other_charges: number | null;
  /** Path on this site of the artwork image the assistant attached. Null for none. */
  artwork_path: string | null;
  /** Set only on a quote with two or more items: the requested lines, with the assistant's prices. */
  line_items: QuoteLine[] | null;
  /** Set only on a quote with two or more items: the lines as the owner approved them. */
  final_items: ApprovedLine[] | null;
  /** The sales tax included in other_charges. Null on quotes approved before tax was worked out here. */
  sales_tax: number | null;
}

export interface BillingDetails {
  companyName: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  zip: string;
}

export interface GarmentOrderRow {
  quote_id: string;
  status: string;
  distributor: string | null;
  style: string | null;
  color: string | null;
  quantity: number | null;
  size_breakdown: string | null;
}

export interface QuoteFileRow {
  file_name: string;
  kind: "logo" | "mockup" | "item";
}

// Timestamps are returned as ISO text so rows are plain data.
const QUOTE_COLUMNS = `
  id::text, status, customer_name, customer_email, customer_phone, product, product_category, garment_color, garment_source,
  quantity, size_breakdown, decoration_method, placement, artwork, requested_date, destination_zip,
  special_requirements, conversation, suggested_style, per_piece_low, per_piece_high, total_low, total_high,
  setup_fee, rush_percent, final_per_piece, final_setup_fee, final_total, other_charges,
  public_token, stripe_session_id, amount_paid, paid_note, transcript,
  company_name, billing_line1, billing_line2, billing_city, billing_state, billing_zip,
  to_char(customer_accepted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS customer_accepted_at,
  to_char(payment_link_sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS payment_link_sent_at,
  follow_up_sms, follow_up_subject, follow_up_body, follow_up_stage,
  to_char(follow_up_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS follow_up_at,
  to_char(emailed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS emailed_at,
  to_char(paid_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS paid_at,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS updated_at,
  to_char(decided_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS decided_at,
  to_char(notified_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS notified_at,
  source, agent_notes, proposed_per_piece, proposed_setup_fee, proposed_other_charges, artwork_path, line_items, final_items, sales_tax
`;

export async function listQuotes(status: QuoteStatus): Promise<QuoteRow[]> {
  const result = await (await pool()).query<QuoteRow>(
    `SELECT ${QUOTE_COLUMNS} FROM quotes WHERE status = $1 ORDER BY updated_at DESC LIMIT 200`,
    [status],
  );
  return result.rows;
}

export async function countQuotesByStatus(): Promise<Record<QuoteStatus, number>> {
  const counts: Record<QuoteStatus, number> = { "awaiting-approval": 0, "in-progress": 0, approved: 0, paid: 0, rejected: 0 };
  const result = await (await pool()).query<{ status: string; total: number }>(
    "SELECT status, count(*)::int AS total FROM quotes GROUP BY status",
  );
  for (const row of result.rows) {
    const status = QUOTE_STATUSES.find((option) => option === row.status);
    if (status) counts[status] = row.total;
  }
  // The Paid tab also lists paid invoices that aren't already there through their quote.
  const invoices = await (await pool()).query<{ total: number }>(`SELECT count(*)::int AS total FROM invoices i WHERE ${PAID_INVOICE_NOT_ON_A_PAID_QUOTE}`);
  counts.paid += invoices.rows[0]?.total ?? 0;
  return counts;
}

/** A paid invoice made by hand, or one whose quote isn't marked paid. Paid quotes are listed themselves. */
export const PAID_INVOICE_NOT_ON_A_PAID_QUOTE = `i.status = 'paid' AND i.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.id = i.quote_id AND q.status = 'paid')`;

export async function getQuote(id: string): Promise<QuoteRow | null> {
  const result = await (await pool()).query<QuoteRow>(`SELECT ${QUOTE_COLUMNS} FROM quotes WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

export async function getGarmentOrder(quoteId: string): Promise<GarmentOrderRow | null> {
  const result = await (await pool()).query<GarmentOrderRow>(
    "SELECT quote_id::text, status, distributor, style, color, quantity, size_breakdown FROM garment_orders WHERE quote_id = $1",
    [quoteId],
  );
  return result.rows[0] ?? null;
}

export async function listQuoteFiles(quoteId: string): Promise<QuoteFileRow[]> {
  const result = await (await pool()).query<QuoteFileRow>(
    "SELECT file_name, kind FROM quote_files WHERE quote_id = $1 ORDER BY created_at, file_name",
    [quoteId],
  );
  return result.rows;
}

export async function getQuoteFile(quoteId: string, fileName: string): Promise<{ contentType: string; bytes: Buffer } | null> {
  const result = await (await pool()).query<{ content_type: string; bytes: Buffer }>(
    "SELECT content_type, bytes FROM quote_files WHERE quote_id = $1 AND file_name = $2",
    [quoteId, fileName],
  );
  const row = result.rows[0];
  return row ? { contentType: row.content_type, bytes: row.bytes } : null;
}

export interface ApprovalPrice {
  perPiece: number;
  setupFee: number;
  /** Shipping plus sales tax. */
  otherCharges: number;
  /** The sales tax part of otherCharges. */
  salesTax: number;
}

/**
 * Records an approval with the final price and gives the quote its customer link.
 * Only a quote that is awaiting approval can be approved. Returns the updated quote, or null.
 */
export async function approveQuote(id: string, price: ApprovalPrice, publicToken: string): Promise<QuoteRow | null> {
  const result = await (await pool()).query<QuoteRow>(
    `UPDATE quotes SET status = 'approved', decided_at = now(), updated_at = now(),
            final_per_piece = $2::numeric, final_setup_fee = $3::numeric, other_charges = $4::numeric,
            final_total = round(($2::numeric * coalesce(quantity, 0) + $3::numeric + $4::numeric), 2),
            public_token = $5, sales_tax = $6
      WHERE id = $1 AND status = 'awaiting-approval' AND line_items IS NULL
      RETURNING ${QUOTE_COLUMNS}`,
    [id, price.perPiece, price.setupFee, price.otherCharges, publicToken, price.salesTax],
  );
  return result.rows[0] ?? null;
}

/** Approves a quote that has several items, each at the price the owner set for it. */
export async function approveQuoteItems(
  id: string,
  lines: ApprovedLine[],
  charges: { setupFee: number; otherCharges: number; salesTax: number },
  total: number,
  publicToken: string,
): Promise<QuoteRow | null> {
  const result = await (await pool()).query<QuoteRow>(
    `UPDATE quotes SET status = 'approved', decided_at = now(), updated_at = now(),
            final_per_piece = NULL, final_items = $2::jsonb, final_setup_fee = $3::numeric, other_charges = $4::numeric,
            final_total = $5::numeric, public_token = $6, sales_tax = $7
      WHERE id = $1 AND status = 'awaiting-approval' AND line_items IS NOT NULL
      RETURNING ${QUOTE_COLUMNS}`,
    [id, JSON.stringify(lines), charges.setupFee, charges.otherCharges, total, publicToken, charges.salesTax],
  );
  return result.rows[0] ?? null;
}

/** Only a quote that is awaiting approval can be rejected. Returns false otherwise. */
export async function rejectQuote(id: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET status = 'rejected', decided_at = now(), updated_at = now() WHERE id = $1 AND status = 'awaiting-approval'",
    [id],
  );
  return result.rowCount === 1;
}

/**
 * Removes a request for good, with its conversation, images and draft garment order. A paid order is
 * a record of a payment and cannot be deleted.
 */
export async function deleteQuote(id: string): Promise<boolean> {
  const result = await (await pool()).query("DELETE FROM quotes WHERE id = $1 AND status <> 'paid'", [id]);
  return result.rowCount === 1;
}

// ---------------------------------------------------------------------------
// Customer quote page, quote email and payment
// ---------------------------------------------------------------------------

/** Looks up an approved or paid quote by its customer link token. */
export async function getQuoteByToken(token: string): Promise<QuoteRow | null> {
  const result = await (await pool()).query<QuoteRow>(
    `SELECT ${QUOTE_COLUMNS} FROM quotes WHERE public_token = $1 AND status IN ('approved', 'paid')`,
    [token],
  );
  return result.rows[0] ?? null;
}

/**
 * The customer approves their quote and gives billing details. Allowed until the quote is paid,
 * so they can correct a mistake. The first approval time is kept.
 */
export async function acceptQuote(token: string, billing: BillingDetails): Promise<boolean> {
  const result = await (await pool()).query(
    `UPDATE quotes SET company_name = $2, billing_line1 = $3, billing_line2 = $4, billing_city = $5, billing_state = $6,
       billing_zip = $7, customer_accepted_at = COALESCE(customer_accepted_at, now()), updated_at = now()
     WHERE public_token = $1 AND status = 'approved'`,
    [token, billing.companyName, billing.line1, billing.line2, billing.city, billing.state, billing.zip],
  );
  return result.rowCount === 1;
}

export async function getLatestMockup(quoteId: string): Promise<{ contentType: string; bytes: Buffer } | null> {
  const result = await (await pool()).query<{ content_type: string; bytes: Buffer }>(
    "SELECT content_type, bytes FROM quote_files WHERE quote_id = $1 AND kind = 'mockup' ORDER BY created_at DESC LIMIT 1",
    [quoteId],
  );
  const row = result.rows[0];
  return row ? { contentType: row.content_type, bytes: row.bytes } : null;
}

export async function markQuoteEmailed(id: string): Promise<void> {
  await (await pool()).query("UPDATE quotes SET emailed_at = now() WHERE id = $1", [id]);
}

export async function setStripeSession(id: string, sessionId: string): Promise<void> {
  await (await pool()).query("UPDATE quotes SET stripe_session_id = $2 WHERE id = $1 AND status = 'approved'", [id, sessionId]);
}

/** Marks an approved quote as paid. Safe to call more than once. */
/** Records a Stripe payment. Returns true only the first time, so follow-up alerts are sent once. */
export async function markQuotePaid(id: string, amountPaid: number): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET status = 'paid', paid_at = now(), updated_at = now(), amount_paid = $2 WHERE id = $1 AND status = 'approved'",
    [id, amountPaid],
  );
  return result.rowCount === 1;
}

/** The owner releases the payment link. The first release time is kept when it is sent again. */
export async function markPaymentLinkSent(id: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET payment_link_sent_at = COALESCE(payment_link_sent_at, now()), updated_at = now() WHERE id = $1 AND status = 'approved'",
    [id],
  );
  return result.rowCount === 1;
}

/** Billing details the customer typed on Stripe's payment page. Only fills in what Stripe returned. */
export async function saveBillingFromPayment(id: string, billing: Partial<BillingDetails>): Promise<void> {
  await (await pool()).query(
    `UPDATE quotes SET company_name = COALESCE($2, company_name), billing_line1 = COALESCE($3, billing_line1),
       billing_line2 = COALESCE($4, billing_line2), billing_city = COALESCE($5, billing_city),
       billing_state = COALESCE($6, billing_state), billing_zip = COALESCE($7, billing_zip), updated_at = now()
     WHERE id = $1`,
    [id, billing.companyName ?? null, billing.line1 ?? null, billing.line2 ?? null, billing.city ?? null, billing.state ?? null, billing.zip ?? null],
  );
}

/** Approved quotes with a Stripe checkout that may have been paid since we last looked. Newest first. */
export async function listQuotesAwaitingPayment(limit: number): Promise<QuoteRow[]> {
  const result = await (await pool()).query<QuoteRow>(
    `SELECT ${QUOTE_COLUMNS} FROM quotes WHERE status = 'approved' AND stripe_session_id IS NOT NULL ORDER BY updated_at DESC LIMIT $1`,
    [limit],
  );
  return result.rows;
}

/**
 * The owner records a payment taken outside this site's pay button (a payment link sent by hand, an
 * invoice, cash, a card in person). Only an approved quote can be marked paid.
 */
export async function markQuotePaidByOwner(id: string, amountPaid: number, note: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET status = 'paid', paid_at = now(), updated_at = now(), amount_paid = $2::numeric, paid_note = $3 WHERE id = $1 AND status = 'approved'",
    [id, amountPaid, note],
  );
  return result.rowCount === 1;
}

/**
 * Saves contact details the customer adds while their chat is still going, so a chat that is abandoned
 * later still has them. Only fills in; never clears a value, and never touches a finished request.
 */
export async function saveContactDuringChat(id: string, contact: CustomerContact): Promise<boolean> {
  const result = await (await pool()).query(
    `UPDATE quotes SET customer_name = COALESCE($2, customer_name), customer_email = COALESCE($3, customer_email),
       customer_phone = COALESCE($4, customer_phone), updated_at = now() WHERE id = $1 AND status = 'in-progress'`,
    [id, contact.name, contact.email, contact.phone],
  );
  return result.rowCount === 1;
}

/** Keeps the latest follow-up message written for a request, so opening the page again costs nothing. */
export async function saveFollowUp(id: string, message: { sms: string; emailSubject: string; emailBody: string; stage: string }): Promise<void> {
  await (await pool()).query(
    "UPDATE quotes SET follow_up_sms = $2, follow_up_subject = $3, follow_up_body = $4, follow_up_stage = $5, follow_up_at = now() WHERE id = $1",
    [id, message.sms, message.emailSubject, message.emailBody, message.stage],
  );
}

/** Owner correction of the customer's contact details, at any stage. Empty values are stored as "not given". */
export async function updateQuoteContact(id: string, contact: CustomerContact): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET customer_name = $2, customer_email = $3, customer_phone = $4, updated_at = now() WHERE id = $1",
    [id, contact.name, contact.email, contact.phone],
  );
  return result.rowCount === 1;
}

/** Marks the owner alert as sent. Returns true only for the first caller, so one quote sends one email. */
export async function claimOwnerNotification(id: string): Promise<boolean> {
  const result = await (await pool()).query(
    "UPDATE quotes SET notified_at = now() WHERE id = $1 AND notified_at IS NULL AND status = 'awaiting-approval'",
    [id],
  );
  return result.rowCount === 1;
}

export async function releaseOwnerNotification(id: string): Promise<void> {
  await (await pool()).query("UPDATE quotes SET notified_at = NULL WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// Conversation reviews and owner-approved guidance for the assistant
// ---------------------------------------------------------------------------

export interface ReviewChat {
  status: QuoteStatus;
  transcript: TranscriptTurn[];
}

/** Recent chats with a saved transcript, newest first. */
export async function listChatsForReview(days: number, limit: number): Promise<ReviewChat[]> {
  const result = await (await pool()).query<ReviewChat>(
    `SELECT status, transcript FROM quotes
      WHERE transcript IS NOT NULL AND updated_at > now() - make_interval(days => $1)
      ORDER BY updated_at DESC LIMIT $2`,
    [days, limit],
  );
  return result.rows;
}

export interface ReviewFindings {
  unansweredQuestions: string[];
  dropOffPoints: string[];
}

export interface NewSuggestion {
  title: string;
  guidance: string;
  reason: string;
}

export async function createReview(
  periodDays: number,
  chatsReviewed: number,
  summary: string,
  findings: ReviewFindings,
  suggestions: NewSuggestion[],
): Promise<number> {
  const database = await pool();
  const review = await database.query<{ id: string }>(
    "INSERT INTO reviews (period_days, chats_reviewed, summary, findings) VALUES ($1, $2, $3, $4::jsonb) RETURNING id::text",
    [periodDays, chatsReviewed, summary, JSON.stringify(findings)],
  );
  const reviewId = Number(review.rows[0]?.id);
  for (const suggestion of suggestions) {
    await database.query("INSERT INTO review_suggestions (review_id, title, guidance, reason) VALUES ($1, $2, $3, $4)", [
      reviewId,
      suggestion.title,
      suggestion.guidance,
      suggestion.reason,
    ]);
  }
  return reviewId;
}

export type SuggestionStatus = "pending" | "approved" | "dismissed";

export interface SuggestionRow {
  id: number;
  review_id: number;
  title: string;
  guidance: string;
  reason: string;
  status: SuggestionStatus;
}

export interface ReviewRow {
  id: number;
  created_at: string;
  period_days: number;
  chats_reviewed: number;
  summary: string;
  findings: ReviewFindings;
  suggestions: SuggestionRow[];
}

export async function listReviews(limit: number): Promise<ReviewRow[]> {
  const database = await pool();
  const reviews = await database.query<Omit<ReviewRow, "suggestions">>(
    `SELECT id::int, period_days, chats_reviewed, summary, findings,
            to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
       FROM reviews ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
  if (reviews.rows.length === 0) return [];
  const suggestions = await database.query<SuggestionRow>(
    "SELECT id::int, review_id::int, title, guidance, reason, status FROM review_suggestions WHERE review_id = ANY($1::bigint[]) ORDER BY id",
    [reviews.rows.map((review) => review.id)],
  );
  return reviews.rows.map((review) => ({
    ...review,
    suggestions: suggestions.rows.filter((suggestion) => suggestion.review_id === review.id),
  }));
}

/** Approve, dismiss, or (for an approved one) switch off a suggestion. */
export async function decideSuggestion(id: number, status: Exclude<SuggestionStatus, "pending">): Promise<void> {
  await (await pool()).query("UPDATE review_suggestions SET status = $2, decided_at = now() WHERE id = $1", [id, status]);
}

/** Approves every suggestion in one review that is still waiting for a decision. */
export async function approvePendingSuggestions(reviewId: number): Promise<void> {
  await (await pool()).query(
    "UPDATE review_suggestions SET status = 'approved', decided_at = now() WHERE review_id = $1 AND status = 'pending'",
    [reviewId],
  );
}

/** Guidance the owner approved, newest first. The assistant reads these in every chat. */
export async function listActiveGuidance(): Promise<SuggestionRow[]> {
  const result = await (await pool()).query<SuggestionRow>(
    `SELECT id::int, review_id::int, title, guidance, reason, status FROM review_suggestions
      WHERE status = 'approved' ORDER BY decided_at DESC LIMIT 30`,
  );
  return result.rows;
}

// ---------------------------------------------------------------------------
// API spend
// ---------------------------------------------------------------------------

export const API_USAGE_KINDS = ["chat", "mockup", "review", "followup", "email", "invoice"] as const;
export type ApiUsageKind = (typeof API_USAGE_KINDS)[number];

export interface NewApiUsage {
  quoteId: string | null;
  kind: ApiUsageKind;
  model: string;
  inputTokens: number;
  cachedInputTokens: number;
  imageInputTokens: number;
  outputTokens: number;
  /** Null when there is no price for the model, so the call is counted but not costed. */
  costUsd: number | null;
}

export async function insertApiUsage(usage: NewApiUsage): Promise<void> {
  await (await pool()).query(
    `INSERT INTO api_usage (quote_id, kind, model, input_tokens, cached_input_tokens, image_input_tokens, output_tokens, cost_usd)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [usage.quoteId, usage.kind, usage.model, usage.inputTokens, usage.cachedInputTokens, usage.imageInputTokens, usage.outputTokens, usage.costUsd],
  );
}

export interface SpendLine {
  kind: ApiUsageKind;
  calls: number;
  cost: number;
  /** Calls with no price on file. Their cost is not in the total. */
  unpriced: number;
}

const spendLines = (rows: Array<{ kind: string; calls: number; cost: number; unpriced: number }>): SpendLine[] =>
  API_USAGE_KINDS.map((kind) => {
    const row = rows.find((candidate) => candidate.kind === kind);
    return { kind, calls: row?.calls ?? 0, cost: row?.cost ?? 0, unpriced: row?.unpriced ?? 0 };
  });

const SPEND_BY_KIND = `kind, count(*)::int AS calls, COALESCE(sum(cost_usd), 0)::float8 AS cost,
  count(*) FILTER (WHERE cost_usd IS NULL)::int AS unpriced`;

/** What one request has cost so far, by kind of call. */
export async function getQuoteSpend(quoteId: string): Promise<SpendLine[]> {
  const result = await (await pool()).query<{ kind: string; calls: number; cost: number; unpriced: number }>(
    `SELECT ${SPEND_BY_KIND} FROM api_usage WHERE quote_id = $1 GROUP BY kind`,
    [quoteId],
  );
  return spendLines(result.rows);
}

export interface SpendPeriod {
  label: string;
  lines: SpendLine[];
}

export interface SpendSummary {
  periods: SpendPeriod[];
  /** Requests that used the API in the last 30 days, and how many of those were paid. */
  requests30: number;
  /** API cost in the last 30 days of calls tied to a request (reviews are not tied to one). */
  requestCost30: number;
  paid30: number;
  /** API cost in the last 30 days of the requests that ended up paid. */
  paidCost30: number;
  recent: Array<{ quoteId: string; title: string | null; customer: string | null; status: string | null; calls: number; cost: number; lastUsed: string }>;
}

/** Totals for the spend page. "Today" is the shop's day in Pacific time. */
export async function getSpendSummary(): Promise<SpendSummary> {
  const db = await pool();
  const windows: Array<[string, string]> = [
    ["Today", "created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Los_Angeles') AT TIME ZONE 'America/Los_Angeles')"],
    ["Last 7 days", "created_at >= now() - interval '7 days'"],
    ["Last 30 days", "created_at >= now() - interval '30 days'"],
    ["All time", "TRUE"],
  ];
  const periods: SpendPeriod[] = [];
  for (const [label, where] of windows) {
    const result = await db.query<{ kind: string; calls: number; cost: number; unpriced: number }>(
      `SELECT ${SPEND_BY_KIND} FROM api_usage WHERE ${where} GROUP BY kind`,
    );
    periods.push({ label, lines: spendLines(result.rows) });
  }
  const perRequest = await db.query<{ requests: number; request_cost: number; paid: number; paid_cost: number }>(
    `SELECT count(*)::int AS requests, COALESCE(sum(u.cost), 0)::float8 AS request_cost,
       count(*) FILTER (WHERE q.status = 'paid')::int AS paid,
       COALESCE(sum(u.cost) FILTER (WHERE q.status = 'paid'), 0)::float8 AS paid_cost
     FROM (SELECT quote_id, sum(cost_usd) AS cost FROM api_usage
           WHERE quote_id IS NOT NULL AND created_at >= now() - interval '30 days' GROUP BY quote_id) u
     LEFT JOIN quotes q ON q.id = u.quote_id`,
  );
  const recent = await db.query<{ quote_id: string; product: string | null; quantity: number | null; customer_name: string | null; status: string | null; calls: number; cost: number; last_used: string }>(
    `SELECT u.quote_id, q.product, q.quantity, q.customer_name, q.status, u.calls, u.cost, u.last_used
     FROM (SELECT quote_id, count(*)::int AS calls, COALESCE(sum(cost_usd), 0)::float8 AS cost,
             to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS last_used, max(created_at) AS latest
           FROM api_usage WHERE quote_id IS NOT NULL GROUP BY quote_id) u
     LEFT JOIN quotes q ON q.id = u.quote_id
     ORDER BY u.latest DESC LIMIT 25`,
  );
  const totals = perRequest.rows[0];
  return {
    periods,
    requests30: totals?.requests ?? 0,
    requestCost30: totals?.request_cost ?? 0,
    paid30: totals?.paid ?? 0,
    paidCost30: totals?.paid_cost ?? 0,
    recent: recent.rows.map((row) => ({
      quoteId: row.quote_id,
      title: row.product ? `${row.quantity ?? ""} ${row.product}`.trim() : null,
      customer: row.customer_name,
      status: row.status,
      calls: row.calls,
      cost: row.cost,
      lastUsed: row.last_used,
    })),
  };
}
