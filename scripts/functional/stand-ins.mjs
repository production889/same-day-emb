// Local stand-ins for OpenAI, Resend and Stripe, used only by the functional tests.
// Nothing here calls a real service.
import http from "node:http";

function inTwoWeeks() {
  return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Starts the stand-in server on a free local port. */
export async function startStandIns() {
  const emails = [];
  /** How many customer messages the stand-in assistant waits for before calling the order complete. */
  const settings = { turnsBeforeComplete: 1, followUpWithPrice: false };
  /** Stripe checkouts by id: what the site asked for, and whether the test has "paid" it. */
  const checkouts = new Map();
  const sessionJson = (id) => {
    const checkout = checkouts.get(id);
    return {
      id,
      url: checkout.paid ? null : `https://checkout.stand-in.test/${id}`,
      status: checkout.paid ? "complete" : "open",
      payment_status: checkout.paid ? "paid" : "unpaid",
      amount_total: checkout.amount,
      customer_details: checkout.paid ? { address: { line1: "1 Test Street", line2: null, city: "Redlands", state: "CA", postal_code: "92373" } } : null,
      custom_fields: checkout.paid ? [{ key: "company", text: { value: "Test Company" } }] : [],
    };
  };
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      const url = request.url ?? "";
      if (url.endsWith("/chat/completions")) {
        const schemaName = JSON.parse(body).response_format?.json_schema?.name;
        if (schemaName === "follow_up") {
          const draft = settings.followUpWithPrice
            ? { sms: "Hi, your order will be $450 total.", emailSubject: "Your order", emailBody: "Hi,\n\nIt is $450.\n\nSame Day Embroidery" }
            : {
                sms: "Hi Sample, this is Same Day Embroidery checking in on your navy polos. Anything you would like to change?",
                emailSubject: "Checking in on your polos",
                emailBody: "Hi Sample,\n\nThis is Same Day Embroidery, checking in on your navy polos.\n\nAnything you would like to change?\n\nSame Day Embroidery",
              };
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(draft) } }], usage: { prompt_tokens: 1200, completion_tokens: 150 } }));
          return;
        }
        const customerTurns = (JSON.parse(body).messages ?? []).filter((message) => message.role === "user").length;
        const ready = customerTurns >= settings.turnsBeforeComplete;
        const turn = {
          reply: ready ? "Got it, thanks." : "Thanks! What color would you like, and where should the logo go?",
          complete: ready,
          brief: {
            product: "polos",
            productCategory: "polos",
            garmentColor: "Navy",
            garmentSource: "we-supply",
            quantity: 50,
            sizeBreakdown: "10 S, 20 M, 20 L",
            decorationMethod: "embroidery",
            artwork: "attached",
            placement: "left chest",
            requestedDate: inTwoWeeks(),
            destinationZip: "92401",
            specialRequirements: null,
          },
          contact: { name: null, email: null, phone: null },
        };
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(turn) } }], usage: { prompt_tokens: 3000, completion_tokens: 400 } }));
      } else if (url.endsWith("/images/edits")) {
        response.end(JSON.stringify({ data: [{ b64_json: Buffer.from("not-a-real-image").toString("base64") }] }));
      } else if (request.method === "POST" && url.endsWith("/v1/checkout/sessions")) {
        const params = new URLSearchParams(body);
        let amount = 0;
        for (let index = 0; params.has(`line_items[${index}][quantity]`); index += 1) {
          amount += Number(params.get(`line_items[${index}][quantity]`)) * Number(params.get(`line_items[${index}][price_data][unit_amount]`));
        }
        const id = `cs_test_${checkouts.size + 1}`;
        checkouts.set(id, { params, amount, paid: false });
        response.end(JSON.stringify(sessionJson(id)));
      } else if (request.method === "GET" && /\/v1\/checkout\/sessions\/cs_test_\d+$/.test(url)) {
        response.end(JSON.stringify(sessionJson(url.split("/").at(-1))));
      } else if (url.endsWith("/emails")) {
        emails.push(JSON.parse(body));
        response.end(JSON.stringify({ id: "stand-in" }));
      } else {
        response.statusCode = 404;
        response.end("{}");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    emails,
    checkouts,
    settings,
    /** Stands in for a customer completing Stripe's payment page. */
    pay: (id) => {
      checkouts.get(id).paid = true;
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
