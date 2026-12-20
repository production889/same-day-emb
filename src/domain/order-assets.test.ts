import { describe, expect, it } from "vitest";

import { readDeadline } from "./deadline-terms";
import { advanceProof, artworkFor, mayAskForApproval, newProof, unstoredAssets, type Asset, type Proof } from "./order-assets";
import { followUpText, staffView } from "./order-handoff";
import { priceOrder } from "./order-pricing";
import { applyChange, emptyOrder, type ChangeEvent, type OrderState } from "./order-state";

function step(proof: Proof, event: Parameters<typeof advanceProof>[1]): Proof {
  const result = advanceProof(proof, event);
  if (!result.ok) throw new Error(result.error);
  return result.proof;
}

describe("proofs", () => {
  const drafted = newProof("p1", "polos", "proof", "2026-12-20T10:00:00Z");

  it("is not sent until the delivery is confirmed", () => {
    expect(advanceProof(drafted, { at: "t", type: "sent" })).toMatchObject({ ok: false });
    expect(step(drafted, { at: "t", type: "sent", deliveryId: "msg-1" }).state).toBe("sent");
  });

  it("keeps a rejection, stops asking for approval, and asks again only after a revision", () => {
    const sent = step(drafted, { at: "t1", type: "sent", deliveryId: "msg-1" });
    expect(mayAskForApproval(sent)).toBe(true);
    const rejected = step(sent, { at: "t2", type: "changes-requested", said: "logo too big, make it navy" });
    expect(rejected.openChanges).toEqual(["logo too big, make it navy"]);
    expect(mayAskForApproval(rejected)).toBe(false);
    expect(advanceProof(rejected, { at: "t3", type: "approved" })).toMatchObject({ ok: false });
    const revised = step(rejected, { at: "t3", type: "revised" });
    expect(revised).toMatchObject({ version: 2, openChanges: [] });
    expect(mayAskForApproval(revised)).toBe(false);
    const resent = step(revised, { at: "t4", type: "sent", deliveryId: "msg-2" });
    expect(mayAskForApproval(resent)).toBe(true);
    expect(resent.history.map((event) => event.type)).toEqual(["drafted", "sent", "changes-requested", "revised", "sent"]);
  });

  it("never approves an AI preview for production", () => {
    const preview = step(newProof("v1", "polos", "preview", "t0"), { at: "t1", type: "sent", deliveryId: "msg-1" });
    expect(mayAskForApproval(preview)).toBe(false);
    expect(advanceProof(preview, { at: "t2", type: "approved" })).toMatchObject({ ok: false });
  });
});

describe("assets", () => {
  const assets: Asset[] = [
    { id: "a1", role: "garment-photo", roleSource: "picture-reader", itemId: "own", placement: null, revision: 1, storedAt: "quote/1/a1" },
    { id: "a2", role: "artwork", roleSource: "customer", itemId: "own", placement: "left chest", revision: 1, storedAt: "quote/1/a2" },
    { id: "a3", role: "artwork", roleSource: "customer", itemId: "own", placement: "left chest", revision: 2, storedAt: null },
  ];

  it("never takes a garment photo as artwork, and only counts stored files", () => {
    expect(artworkFor(assets.slice(0, 1), "own")).toBeNull();
    expect(artworkFor(assets, "own")?.id).toBe("a2");
    expect(unstoredAssets(assets).map((asset) => asset.id)).toEqual(["a3"]);
  });
});

describe("staff view and follow-up", () => {
  function build(events: ChangeEvent[]): OrderState {
    return events.reduce((state, event) => {
      const result = applyChange(state, event);
      if (!result.ok) throw new Error(result.error);
      return result.state;
    }, emptyOrder());
  }
  const state = build([
    {
      eventId: "m1",
      source: "customer",
      operations: [
        { op: "add-item", id: "polos" },
        { op: "set-item", id: "polos", field: "supply", value: "shop" },
        { op: "set-item", id: "polos", field: "category", value: "polos" },
        { op: "set-item", id: "polos", field: "quantity", value: 2 },
        { op: "set-item", id: "polos", field: "method", value: "embroidery" },
        { op: "add-item", id: "ls" },
        { op: "set-item", id: "ls", field: "style", value: "long-sleeve shirt" },
        { op: "set-item", id: "ls", field: "quantity", value: 2 },
        { op: "set-item", id: "ls", field: "method", value: "dtf" },
        { op: "set-order", field: "fulfillment", value: "pickup" },
        { op: "set-order", field: "deadline", value: readDeadline("before Dec 25", "2026-12-01", "America/Los_Angeles") },
      ],
    },
    { eventId: "d1", source: "default", operations: [{ op: "set-item", id: "polos", field: "style", value: "Port Authority K500 Silk Touch Polo" }] },
  ]);

  it("shows line methods, deadline meaning, assumptions and why it needs a person", () => {
    const view = staffView(state, { estimate: priceOrder(state, { todayIso: "2026-12-01", now: "t" }), timing: null, assets: [], proofs: [] });
    expect(view.summary).toEqual(["2 polos (we supply) [assumed style: Port Authority K500 Silk Touch Polo, not chosen by the customer] - embroidery", "2 long-sleeve shirt - DTF print"]);
    expect(view.deadline).toMatch(/said: "before Dec 25", latest acceptable 2026-12-24 \(exclusive\)/);
    expect(view.assumed.join(" ")).toMatch(/garment style.*\[default\]/);
    expect(view.estimate).toMatchObject({ kind: "needs-staff", stale: false });
    expect(view.reviewReasons.length).toBeGreaterThan(0);
  });

  it("writes the follow-up from the same state and asks only for what is missing", () => {
    const text = followUpText(state, "Sam");
    expect(text).toContain("- 2 polos (we supply)");
    expect(text).toContain("- 2 long-sleeve shirt - DTF print");
    expect(text).not.toMatch(/quantity|pickup or shipping|delivery ZIP|deadline/);
    expect(text).toMatch(/still need: .*garment style/);
  });
});
