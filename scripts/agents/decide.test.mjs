import { describe, expect, it } from "vitest";

import { decide, parseAllowList } from "./decide.mjs";

const base = {
  enabled: true,
  hasAuth: true,
  allowedUsers: ["owner-login"],
  labels: [],
};
const mention = { ...base, event: "issue_comment", actor: "Owner-Login", actorType: "User", association: "OWNER", body: "@claude fix it" };
const correction = { ...base, event: "workflow_dispatch", actor: "github-actions[bot]", mode: "correction", pr: "12" };

describe("builder guard", () => {
  it("stays off until the owner switches it on", () => {
    expect(decide({ ...mention, enabled: false }).run).toBe(false);
    expect(decide({ ...mention, hasAuth: false }).run).toBe(false);
    expect(decide({ ...mention, allowedUsers: [] }).run).toBe(false);
  });

  it("runs for an allowed person with write access who mentions @claude", () => {
    expect(decide(mention).run).toBe(true);
  });

  it("refuses a mention from anyone else", () => {
    expect(decide({ ...mention, actor: "stranger" }).run).toBe(false);
    expect(decide({ ...mention, association: "CONTRIBUTOR" }).run).toBe(false);
    expect(decide({ ...mention, association: "NONE" }).run).toBe(false);
    expect(decide({ ...mention, body: "please fix" }).run).toBe(false);
  });

  it("refuses a mention written by a bot, so the agents cannot start each other by comment", () => {
    expect(decide({ ...mention, actorType: "Bot", actor: "claude[bot]" }).run).toBe(false);
    expect(decide({ ...mention, actorType: "Bot", actor: "owner-login" }).run).toBe(false);
  });

  it("allows two automatic corrections, then hands over to the owner", () => {
    expect(decide(correction)).toMatchObject({ run: true, addLabels: ["agent-correction-1"] });
    expect(decide({ ...correction, labels: ["agent-correction-1"] })).toMatchObject({ run: true, addLabels: ["agent-correction-2"] });
    expect(decide({ ...correction, labels: ["agent-correction-1", "agent-correction-2"] })).toMatchObject({
      run: false,
      addLabels: ["needs-owner-review"],
    });
  });

  it("stops everything while the owner-review label is on", () => {
    expect(decide({ ...correction, labels: ["needs-owner-review"] }).run).toBe(false);
    expect(decide({ ...mention, labels: ["needs-owner-review"] }).run).toBe(false);
  });

  it("only lets the reviewer workflow or an allowed person ask for a correction", () => {
    expect(decide({ ...correction, actor: "stranger" }).run).toBe(false);
    expect(decide({ ...correction, actor: "owner-login" }).run).toBe(true);
    expect(decide({ ...correction, pr: "12; rm -rf /" }).run).toBe(false);
  });

  it("dispatches a task only for an allowed person and a real task path", () => {
    const task = { ...base, event: "workflow_dispatch", actor: "owner-login", mode: "task", task: "tasks/002-footer.md" };
    expect(decide(task).run).toBe(true);
    expect(decide({ ...task, actor: "github-actions[bot]" }).run).toBe(false);
    expect(decide({ ...task, task: "../.github/workflows/builder.yml" }).run).toBe(false);
    expect(decide({ ...task, task: "tasks/README.md" }).run).toBe(false);
  });

  it("ignores other events", () => {
    expect(decide({ ...base, event: "push", actor: "owner-login" }).run).toBe(false);
  });

  it("reads the allow-list", () => {
    expect(parseAllowList(" Owner-Login, other ,, ")).toEqual(["owner-login", "other"]);
    expect(parseAllowList(undefined)).toEqual([]);
  });
});
