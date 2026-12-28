import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { homeFor, isLeadershipRole, isOfficeRole, isShopRole, landingFor, staffEmail, staffUsername } from "./staff";

describe("staffUsername", () => {
  it("tidies a username", () => {
    expect(staffUsername(" Jenny.P ")).toBe("jenny.p");
  });
  it("refuses what can't be one, and the owner's", () => {
    for (const bad of ["", "j", "jenny p", "jenny@shop", "-jenny", "x".repeat(31), "Owner"]) expect(staffUsername(bad)).toBeNull();
  });
});

describe("homeFor", () => {
  it("never sends production staff to the quotes", () => {
    expect(homeFor("production")).toBe("/admin/inbox");
    expect(homeFor("front-office")).toBe("/admin");
    expect(homeFor("owner")).toBe("/admin");
  });
});

describe("landingFor", () => {
  it("starts the office on Today and production staff on their conversations", () => {
    expect(landingFor("owner")).toBe("/admin/today");
    expect(landingFor("front-office")).toBe("/admin/today");
    expect(landingFor("production")).toBe("/admin/inbox");
  });
});

describe("the digitizer role", () => {
  it("only ever lands on digitizing, and is not the office", () => {
    expect([homeFor("digitizer"), landingFor("digitizer")]).toEqual(["/admin/digitizing", "/admin/digitizing"]);
    expect((["owner", "front-office", "production", "digitizer"] as const).filter(isOfficeRole)).toEqual(["owner", "front-office"]);
  });
  it("needs a real email address", () => {
    expect(staffEmail(" Ana@Example.test ")).toBe("ana@example.test");
    for (const bad of ["", "ana", "ana@shop", "a b@example.test", "ana@example.test, ben@example.test"]) expect(staffEmail(bad)).toBeNull();
  });
});

describe("the marketing role", () => {
  it("only ever lands on marketing, and is neither the office nor the shop", () => {
    expect([homeFor("marketing"), landingFor("marketing")]).toEqual(["/admin/marketing", "/admin/marketing"]);
    expect((["owner", "front-office", "production", "digitizer", "marketing"] as const).filter(isShopRole)).toEqual(["owner", "front-office", "production"]);
    expect(isOfficeRole("marketing")).toBe(false);
  });
});

describe("the integrator role", () => {
  it("is the office and leadership, and lands on Today", () => {
    expect([isOfficeRole("integrator"), isShopRole("integrator"), isLeadershipRole("integrator")]).toEqual([true, true, true]);
    expect(landingFor("integrator")).toBe("/admin/today");
  });
  it("leaves EOS to the owner and the integrator", () => {
    expect((["owner", "integrator", "front-office", "production", "digitizer", "marketing"] as const).filter(isLeadershipRole)).toEqual(["owner", "integrator"]);
  });
});

/** Roles are allowed by name. "Not production" would let any new role in. */
describe("role checks", () => {
  it("never treat everyone but production staff as the office on the server", () => {
    const root = path.resolve(__dirname, "../server");
    const loose = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts"))
      .filter((file) => /role !== "production"\) return true|role !== "production";/.test(readFileSync(path.join(root, file), "utf8")));
    expect(loose).toEqual([]);
  });
});

/** A page, route or action without its own check would be open to anyone who has the address. */
describe("every back office page, route and action checks who is asking", () => {
  const root = path.resolve(__dirname, "../app/admin");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
  const GUARD = /await (requireAdmin|requireOwner|requireLeadership|requireStaff|requireDigitizing|requireMarketing|isAdmin)\(\)|await requireEosTool\("[a-z0-9]+"\)|const user = await currentUser\(\);\s+if \(user === null\) return/;
  // Open by design: signing in, and choosing a password from a private link.
  const OPEN_FILES = ["sign-in/page.tsx", "welcome/[token]/page.tsx"];
  const OPEN_ACTIONS = ["signInAction", "signOutAction", "choosePasswordAction"];

  it.each(files.filter((file) => /(^|\/)(page\.tsx|route\.ts)$/.test(file) && !OPEN_FILES.includes(file)))("%s", (file) => {
    expect(readFileSync(path.join(root, file), "utf8")).toMatch(GUARD);
  });
  it.each(files.filter((file) => /(^|\/)actions\.ts$/.test(file)))("%s", (file) => {
    const actions = readFileSync(path.join(root, file), "utf8").split(/^export async function /m).slice(1);
    const unchecked = actions.filter((action) => !GUARD.test(action.slice(0, 400))).map((action) => action.slice(0, action.indexOf("(")));
    expect(unchecked.filter((name) => !OPEN_ACTIONS.includes(name))).toEqual([]);
  });
});
