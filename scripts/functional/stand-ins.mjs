// Local stand-ins for OpenAI, Resend and Stripe, used only by the functional tests.
// Nothing here calls a real service.
import http from "node:http";

function inTwoWeeks() {
  return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Starts the stand-in server on a free local port. */
export async function startStandIns() {
  const emails = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      const url = request.url ?? "";
      if (url.endsWith("/chat/completions")) {
        const turn = {
          reply: "Got it, thanks.",
          complete: true,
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
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(turn) } }] }));
      } else if (url.endsWith("/images/edits")) {
        response.end(JSON.stringify({ data: [{ b64_json: Buffer.from("not-a-real-image").toString("base64") }] }));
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
  return { origin: `http://127.0.0.1:${port}`, emails, close: () => new Promise((resolve) => server.close(resolve)) };
}
