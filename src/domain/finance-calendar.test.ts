import { describe, expect, it } from "vitest";

import { doneKey, financeTasks, isListedTask } from "./finance-calendar";

const find = (today: string, key: string, done = new Set<string>()) => financeTasks(today, done).filter((task) => task.key === key);

describe("financeTasks", () => {
  it("puts the Q4 sales tax return on January 31 of the next year", () => {
    const salesTax = find("2026-12-21", "sales-tax");
    expect(salesTax).toContainEqual(expect.objectContaining({ period: "2026-Q4", due: "2027-01-31", status: "upcoming" }));
    // Q3 was due Oct 31, 51 days ago and not marked done, so it shows as missed.
    expect(salesTax).toContainEqual(expect.objectContaining({ period: "2026-Q3", due: "2026-10-31", status: "overdue" }));
  });

  it("hides a missed task once it is marked done", () => {
    const done = new Set([doneKey("sales-tax", "2026-Q3")]);
    expect(find("2026-12-21", "sales-tax", done).map((task) => task.period)).toEqual(["2026-Q4"]);
  });

  it("keeps a task done ahead of time on the list, marked done", () => {
    const done = new Set([doneKey("sales-tax", "2026-Q4")]);
    expect(find("2026-12-21", "sales-tax", done)).toContainEqual(expect.objectContaining({ period: "2026-Q4", status: "done" }));
  });

  it("dates corporate estimated tax on the 15th of April, June, September and December", () => {
    const dues = ["2026-03-20", "2026-06-01", "2026-09-01", "2026-12-01"].map((today) => find(today, "estimated-tax").find((task) => task.daysLeft >= 0)?.due);
    expect(dues).toEqual(["2026-04-15", "2026-06-15", "2026-09-15", "2026-12-15"]);
  });

  it("asks to reconcile the month before by the 10th", () => {
    expect(find("2026-12-05", "reconcile")).toContainEqual(expect.objectContaining({ period: "2026-11", periodLabel: "Nov 2026", due: "2026-12-10", status: "due-soon" }));
    expect(find("2027-01-03", "reconcile")).toContainEqual(expect.objectContaining({ period: "2026-12", due: "2027-01-10" }));
  });

  it("asks to categorize each week, due Friday", () => {
    const weeks = find("2026-12-21", "categorize");
    expect(weeks.at(-1)).toMatchObject({ period: "2026-W52", due: "2026-12-25" });
    expect(weeks).toHaveLength(3);
  });

  it("dates the 1099s and the return for the year before", () => {
    expect(find("2026-12-21", "1099-nec")).toContainEqual(expect.objectContaining({ period: "2026", due: "2027-01-31" }));
    expect(find("2027-02-01", "tax-return")).toContainEqual(expect.objectContaining({ period: "2026", due: "2027-04-15" }));
  });

  it("puts missed tasks first", () => {
    const statuses = financeTasks("2026-12-21", new Set()).map((task) => task.status);
    expect(statuses.indexOf("overdue")).toBe(0);
    expect(statuses.lastIndexOf("overdue")).toBeLessThan(statuses.indexOf("upcoming"));
  });

  it("only accepts tasks the list shows", () => {
    expect(isListedTask("2026-12-21", "sales-tax", "2026-Q4")).toBe(true);
    expect(isListedTask("2026-12-21", "sales-tax", "2019-Q1")).toBe(false);
    expect(isListedTask("2026-12-21", "made-up", "2026-Q4")).toBe(false);
  });
});
