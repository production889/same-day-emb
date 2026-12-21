// Functional checks for "@invoice" in a text reply. Called by staff.mjs with Maria (front office) and
// Jenny (production) signed in.
export async function runTextInvoiceChecks({ jenny, maria, check, formOn, one, database, standIns }) {
  const phone = "+16265550191";
  const at = (path) => `${path}?phone=${encodeURIComponent(phone)}`;
  const read = async (person, path) => (await (await person.get(path)).text()).replace(/<!-- -->/g, "");
  const save = (direction, kind, body) => database.query("INSERT INTO sms_messages (direction, phone, body, kind, status, media_count) VALUES ($1, $2, $3, $4, 'received', 0)", [direction, phone, body, kind]);
  const reply = async (person, path, body) => {
    const form = formOn(await read(person, path), "Reply to the customer");
    form.set("body", body);
    return (await person.post(path, form)).headers.get("location") ?? "";
  };
  const drafts = async () => (await one("SELECT count(*)::int AS n FROM invoices WHERE text_phone = $1", [phone])).n;

  await save("in", "inbound", "Hi, Pat Moreno here, pat@moreno.test. 24 black hats and some polos by Friday, I'll pick up. Can you do the polos for $9?");
  await save("out", "ai-reply", "Starting at $17 each for hats");
  await save("out", "reply", "Hats are $14.50 each plus a $50 setup");

  const line = (extra) => ({ style: null, quantity: null, sizeCounts: [], priceEach: null, ...extra });
  const order = {
    items: [line({ description: "Black hats", quantity: 24, priceEach: "$14.50" }), line({ description: "Polos", quantity: 30, priceEach: "$9" }), line({ description: "Hat sample", quantity: 24, priceEach: "$17" })],
    setupFee: "$50", shipping: null, discount: null, decoration: null, deadline: "by Friday", fulfillment: "pickup", customerName: "Pat Moreno", customerEmail: "pat@moreno.test",
  };

  // The reader fails: the text still goes out, and staff are told.
  const unread = await reply(maria, at("/admin/texts"), "Yes, we will send you an invoice @invoice");
  check("@invoice is taken out of the text the customer gets", standIns.texts.at(-1).to === phone && standIns.texts.at(-1).body === "Yes, we will send you an invoice", standIns.texts.at(-1).body);
  check("when the conversation can't be read, staff are told and no invoice is made", unread.includes("text=sent-invoice-unread") && (await drafts()) === 0, unread);
  standIns.settings.textOrder = { ...order, items: [] };
  const none = await reply(maria, at("/admin/texts"), "@invoice");
  check("a conversation with no order makes no invoice", none.includes("text=invoice-none") && (await drafts()) === 0, none);

  standIns.settings.textOrder = order;
  const before = standIns.texts.length;
  const made = await reply(maria, at("/admin/texts"), "@invoice");
  const invoice = await one("SELECT i.*, c.name, c.email, c.phone FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.text_phone = $1", [phone]);
  check("@invoice by itself makes a draft and texts nothing", made.includes(`/admin/invoices/${invoice?.id}`) && standIns.texts.length === before, made);
  check("the whole conversation is read, with who wrote what", /CUSTOMER: Hi, Pat[\s\S]*AUTOMATIC MESSAGE: Starting[\s\S]*SHOP STAFF: Hats are/.test(standIns.conversationsRead.at(-1)), standIns.conversationsRead.at(-1));
  const [hats, polos, sample, setup] = invoice?.items ?? [];
  check("a price the shop texted is filled in, with setup on its own line", hats?.unitCents === 1450 && hats.quantity === 24 && setup?.kind === "setup" && setup.unitCents === 5000, JSON.stringify(invoice?.items));
  check("a price from the customer or the AI is not used", polos?.unitCents === null && sample?.unitCents === null);
  check("a quantity nobody wrote is left for staff", polos?.quantity === 0);
  check("the customer, deadline and pickup come from the conversation", invoice?.name === "Pat Moreno" && invoice.email === "pat@moreno.test" && invoice.phone === phone && invoice.deadline === "by Friday" && invoice.fulfillment === "pickup");
  check("the draft waits for a person: not finalized, tax and due date not chosen", invoice?.status === "draft" && invoice.needs_review === true && invoice.stripe_invoice_id === null && invoice.tax_treatment === null && invoice.due_days === null);
  const draftPage = await read(maria, made);
  check("the draft page says where it came from and what to check", draftPage.includes("Draft made from the text conversation") && draftPage.includes("Open the conversation") && draftPage.includes("I checked this draft against the conversation"));

  const again = await reply(maria, at("/admin/texts"), "@invoice");
  check("asking again opens the same draft", again.includes(`/admin/invoices/${invoice?.id}`) && again.includes("from-texts-existing") && (await drafts()) === 1, again);

  // Production staff can answer when tagged, but can't make invoices.
  const note = formOn(await read(maria, at("/admin/texts")), "Save note");
  note.set("note", "@jenny can you answer?");
  await maria.post(at("/admin/texts"), note);
  const sentBefore = standIns.texts.length;
  const refused = await reply(jenny, at("/admin/inbox"), "Coming up @invoice");
  check("production staff can't make an invoice, and nothing is sent", refused.includes("text=invoice-office") && standIns.texts.length === sentBefore && (await drafts()) === 1, refused);
  standIns.settings.textOrder = null;
}
