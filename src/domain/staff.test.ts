import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { homeFor, landingFor, staffUsername } from "./staff";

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

/** A page, route or action without its own check would be open to anyone who has the address. */
describe("every back office page, route and action checks who is asking", () => {
  const root = path.resolve(__dirname, "../app/admin");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
  const GUARD = /await (requireAdmin|requireOwner|requireStaff|isAdmin)\(\)|const user = await currentUser\(\);\s+if \(user === null\) return/;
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
