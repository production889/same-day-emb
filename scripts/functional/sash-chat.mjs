// Functional checks for a sash or stole in the website chat, over two turns: an unclear "sash" is asked about
// once, then priced from the customer's answer, or left to the owner when the answer still doesn't settle it.
import { randomUUID } from "node:crypto";

const QUESTION_START = "Quick question so I price it right: is it a graduation stole that hangs around the neck";

export async function runSashChatChecks({ origin, database, standIns, check }) {
  // Its own visitor address, so these turns don't count toward the main chat checks' rate limit.
  const headers = { "content-type": "application/json", "x-forwarded-for": "203.0.113.58" };
  const brief = { product: "sash", productCategory: "other", garmentSource: "customer-supplied", quantity: 2, ownItemKind: "sash", sashWorn: null, designSpot: null, stolePlacements: { text: 1, longText: 0, logo: 0 } };
  const send = async (conversationId, messages) => {
    const response = await fetch(`${origin}/api/intake`, {
      method: "POST",
      headers,
      body: JSON.stringify({ conversationId, artworkAttached: false, mockupShown: false, itemPhotoAttached: false, messages }),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };

  /** Two turns, the second with the customer's answer; the stand-in model repeats the question on it. */
  const twoTurns = async (answer, answerBrief) => {
    const conversationId = randomUUID();
    const opening = { role: "user", content: "Can you put names on 2 sashes I have?" };
    standIns.settings.turnsBeforeComplete = 99;
    standIns.settings.brief = brief;
    const first = await send(conversationId, [opening]);
    standIns.settings.brief = { ...brief, ...answerBrief };
    standIns.settings.chatReply = `${QUESTION_START}, or a sash worn across the body from one shoulder?`;
    const second = await send(conversationId, [opening, { role: "assistant", content: first.body.reply ?? "" }, { role: "user", content: answer }]);
    standIns.settings.chatReply = null;
    standIns.settings.brief = {};
    standIns.settings.turnsBeforeComplete = 1;
    const saved = (await database.query("SELECT per_piece_low FROM quotes WHERE id = $1", [conversationId])).rows[0];
    return {
      firstReply: first.body.reply ?? "",
      firstPrice: first.body.estimate?.perPieceLow ?? null,
      secondReply: second.body.reply ?? "",
      secondPrice: second.body.estimate?.perPieceLow ?? null,
      secondTotal: second.body.estimate?.totalLow ?? null,
      saved: saved?.per_piece_low ?? null,
      ok: first.status === 200 && second.status === 200,
    };
  };

  const asksOnce = (result) => result.firstReply.startsWith(QUESTION_START) && result.firstPrice === null && !result.secondReply.includes(QUESTION_START);

  const stole = await twoTurns("It's for my graduation, it hangs around the neck", { sashWorn: "around-neck" });
  check(
    "web chat: an unclear sash is asked about once, then a graduation stole gets the stole price",
    stole.ok && asksOnce(stole) && stole.secondPrice === 25 && stole.secondTotal === 50 && stole.saved === 25 && !/\$\s?\d/.test(stole.secondReply),
    JSON.stringify(stole),
  );

  const sash = await twoTurns("It goes across the body, it's for a pageant", { sashWorn: "across-body" });
  check(
    "web chat: an unclear sash is asked about once, then one worn across the body keeps the $40 sash price",
    sash.ok && asksOnce(sash) && sash.secondPrice === 40 && sash.secondTotal === 80 && sash.saved === 40,
    JSON.stringify(sash),
  );

  const unclear = await twoTurns("Not sure, it was a gift", { sashWorn: null });
  check(
    "web chat: an unclear sash whose answer is still unclear gets no price and is not asked again",
    unclear.ok && asksOnce(unclear) && unclear.secondPrice === null && unclear.saved === null && unclear.secondReply.includes("Our team will check which it is"),
    JSON.stringify(unclear),
  );
}
