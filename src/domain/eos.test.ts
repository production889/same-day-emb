import { describe, expect, it } from "vitest";

import {
  DEFAULT_INTEGRATOR_TOOLS,
  EOS_TOOLS,
  L10_MINUTES,
  averageRating,
  formatValue,
  goalText,
  isIsoDate,
  isTodoLate,
  nextQuarter,
  onGoal,
  possibleParents,
  previousQuarter,
  quarterEnd,
  quarterOf,
  readNumber,
  readTools,
  readRating,
  recentWeeks,
  rockCompletion,
  seatTree,
  todoCompletion,
  weekStart,
  type Seat,
} from "./eos";

describe("weeks", () => {
  it("start on Monday", () => {
    expect(weekStart("2026-12-28")).toBe("2026-12-28"); // a Monday
    expect(weekStart("2027-01-03")).toBe("2026-12-28"); // the Sunday after
    expect(weekStart("2026-12-30")).toBe("2026-12-28");
  });
  it("list the recent Mondays, oldest first", () => {
    expect(recentWeeks("2026-12-30", 3)).toEqual(["2026-12-14", "2026-12-21", "2026-12-28"]);
  });
  it("refuse days that don't exist", () => {
    expect(isIsoDate("2027-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
  });
});

describe("quarters", () => {
  it("come from the calendar", () => {
    expect(quarterOf("2026-12-28")).toBe("2026-Q4");
    expect(quarterOf("2027-01-01")).toBe("2027-Q1");
    expect(quarterOf("2027-06-30")).toBe("2027-Q2");
  });
  it("roll over the year", () => {
    expect(nextQuarter("2026-Q4")).toBe("2027-Q1");
    expect(previousQuarter("2027-Q1")).toBe("2026-Q4");
  });
  it("end on their last day", () => {
    expect(quarterEnd("2026-Q4")).toBe("2026-12-31");
    expect(quarterEnd("2027-Q1")).toBe("2027-03-31");
    expect(quarterEnd("2027-Q2")).toBe("2027-06-30");
  });
});

describe("the Scorecard", () => {
  it("checks a number against its goal in either direction", () => {
    expect(onGoal({ goal: 20, direction: "at-least" }, 20)).toBe(true);
    expect(onGoal({ goal: 20, direction: "at-least" }, 19)).toBe(false);
    expect(onGoal({ goal: 2, direction: "at-most" }, 3)).toBe(false);
    expect(onGoal({ goal: 2, direction: "at-most" }, null)).toBeNull();
  });
  it("reads typed numbers, and refuses what isn't one", () => {
    expect(readNumber("$1,250.50")).toBe(1250.5);
    expect(readNumber("85%")).toBe(85);
    expect(readNumber(" ")).toBeNull();
    expect(readNumber("twelve")).toBeUndefined();
    expect(readNumber("1e5")).toBeUndefined();
  });
  it("shows numbers the way they were meant", () => {
    expect(formatValue(1250.5, "dollars")).toBe("$1,250.5");
    expect(formatValue(-40, "dollars")).toBe("-$40");
    expect(formatValue(85, "percent")).toBe("85%");
    expect(goalText({ goal: 20, direction: "at-least", unit: "number" })).toBe("≥ 20");
  });
});

describe("Rocks, to-dos and meetings", () => {
  it("count Rocks done", () => {
    expect(rockCompletion(["done", "on-track", "done", "not-done"])).toEqual({ done: 2, total: 4, percent: 50 });
    expect(rockCompletion([]).percent).toBeNull();
  });
  it("count only to-dos due in the last 7 days, done by their due date", () => {
    const today = "2026-12-28";
    const todos = [
      { due: "2026-12-24", doneOn: "2026-12-23" }, // on time
      { due: "2026-12-24", doneOn: "2026-12-26" }, // late
      { due: "2026-12-27", doneOn: null }, // not done
      { due: "2026-12-10", doneOn: null }, // older than a week
      { due: "2027-01-02", doneOn: null }, // not due yet
    ];
    expect(todoCompletion(todos, today)).toEqual({ done: 1, total: 3, percent: 33 });
    expect(isTodoLate({ due: "2026-12-27", doneOn: null }, today)).toBe(true);
    expect(isTodoLate({ due: "2026-12-28", doneOn: null }, today)).toBe(false);
  });
  it("rate meetings 1 to 10", () => {
    expect(readRating("9")).toBe(9);
    expect(["0", "11", "8.5", ""].map(readRating)).toEqual([null, null, null, null]);
    expect(averageRating([8, 9, 10])).toBe(9);
    expect(averageRating([])).toBeNull();
  });
  it("has a 90-minute agenda", () => {
    expect(L10_MINUTES).toBe(90);
  });
});

describe("the Accountability Chart", () => {
  const seat = (id: string, parentId: string | null, position = 0): Seat => ({ id, title: id, person: "", duties: "", parentId, position });

  it("builds the tree, and puts loops and missing parents at the top", () => {
    const tree = seatTree([seat("visionary", null), seat("integrator", "visionary"), seat("ops", "integrator", 2), seat("sales", "integrator", 1), seat("lost", "gone"), seat("a", "b"), seat("b", "a")]);
    expect(tree.map((node) => node.id)).toEqual(["a", "b", "lost", "visionary"]);
    const integrator = tree.find((node) => node.id === "visionary")!.children[0];
    expect(integrator?.children.map((node) => node.id)).toEqual(["sales", "ops"]);
  });
  it("never lets a seat report to itself or a seat under it", () => {
    const seats = [seat("visionary", null), seat("integrator", "visionary"), seat("ops", "integrator"), seat("sales", null)];
    expect(possibleParents(seats, "integrator").map((option) => option.id)).toEqual(["visionary", "sales"]);
  });
});

describe("EOS access", () => {
  it("starts a new Integrator on To-dos only", () => {
    expect(DEFAULT_INTEGRATOR_TOOLS).toEqual(["todos"]);
  });
  it("keeps only real tools, in the usual order", () => {
    expect(readTools(["todos", "admin", "scorecard", 3, "todos"])).toEqual(["scorecard", "todos"]);
    expect(readTools([])).toEqual([]);
    expect(readTools([...EOS_TOOLS].reverse())).toEqual([...EOS_TOOLS]);
  });
});
