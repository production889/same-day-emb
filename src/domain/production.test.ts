import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  byDue,
  checklist,
  isOverdue,
  isReady,
  matchesFilter,
  needsYou,
  phaseOf,
  rowStatus,
  shortName,
  suggestDepartment,
  suggestPerson,
  todayCounts,
  waitingOn,
  type JobFacts,
  type JobView,
  type ProductionSettings,
} from "./production";

// Made-up people and jobs only.
const STAFF = [
  { id: "p-1", name: "Javier Example", role: "production", active: true },
  { id: "p-2", name: "Dana Sample", role: "production", active: true },
  { id: "p-3", name: "Old Login", role: "production", active: false },
];

const done: JobFacts = {
  department: "embroidery",
  quoteStatus: "paid",
  paidAt: "2026-12-18T10:00:00Z",
  garmentSource: "we-supply",
  garmentsOrderedAt: "2026-12-18T11:00:00Z",
  garmentsReceivedAt: "2026-12-19T09:00:00Z",
  hasDst: true,
  proofApprovedAt: "2026-12-19T12:00:00Z",
};

const settings = (changes: Partial<ProductionSettings> = {}): ProductionSettings => ({ ...DEFAULT_SETTINGS, ...changes });

describe("suggestDepartment", () => {
  it("follows the quote's decoration method", () => {
    expect(suggestDepartment("embroidery")).toBe("embroidery");
    expect(suggestDepartment("dtf")).toBe("dtf");
  });
  it("suggests nothing when the quote doesn't say", () => {
    expect(suggestDepartment(null)).toBeNull();
    expect(suggestDepartment("screen print")).toBeNull();
  });
});

describe("suggestPerson", () => {
  it("suggests the person named Javier for embroidery while no one is set", () => {
    expect(suggestPerson("embroidery", settings(), STAFF)).toBe("p-1");
  });
  it("uses the embroidery setting when it names an active person", () => {
    expect(suggestPerson("embroidery", settings({ embroideryPersonId: "p-2" }), STAFF)).toBe("p-2");
  });
  it("falls back when the set person's login is off", () => {
    expect(suggestPerson("embroidery", settings({ embroideryPersonId: "p-3" }), STAFF)).toBe("p-1");
  });
  it("guesses nobody when two people share the name", () => {
    const twins = [...STAFF, { id: "p-4", name: "javier other", role: "front-office", active: true }];
    expect(suggestPerson("embroidery", settings(), twins)).toBeNull();
  });
  it("leaves DTF to the setting, which starts empty", () => {
    expect(suggestPerson("dtf", settings(), STAFF)).toBeNull();
    expect(suggestPerson("dtf", settings({ dtfPersonId: "p-2" }), STAFF)).toBe("p-2");
  });
  it("suggests nobody without a department", () => {
    expect(suggestPerson(null, settings(), STAFF)).toBeNull();
  });
});

describe("shortName", () => {
  it("keeps the first name and the last initial", () => {
    expect(shortName("Javier Example")).toBe("Javier E.");
    expect(shortName("  Dana  ")).toBe("Dana");
  });
});

describe("readiness", () => {
  it("is ready when all four checks are done", () => {
    expect(isReady(done, settings())).toBe(true);
    expect(waitingOn(done, settings())).toEqual([]);
  });

  it("waits on each missing check, in checklist order", () => {
    const facts: JobFacts = { ...done, paidAt: null, garmentsReceivedAt: null, hasDst: false, proofApprovedAt: null };
    expect(isReady(facts, settings())).toBe(false);
    expect(waitingOn(facts, settings())).toEqual(["unpaid", "garments-ordered", "digitize-after-payment", "proof"]);
  });

  it("is not ready when only one check is missing", () => {
    for (const missing of [{ paidAt: null }, { garmentsReceivedAt: null }, { hasDst: false }, { proofApprovedAt: null }]) {
      expect(isReady({ ...done, ...missing }, settings())).toBe(false);
    }
  });

  it("says whether garments were ordered, or are the customer's own", () => {
    expect(waitingOn({ ...done, garmentsReceivedAt: null, garmentsOrderedAt: null }, settings())).toEqual(["garments-not-ordered"]);
    expect(waitingOn({ ...done, garmentsReceivedAt: null }, settings())).toEqual(["garments-ordered"]);
    expect(waitingOn({ ...done, garmentsReceivedAt: null, garmentSource: "customer-supplied" }, settings())).toEqual(["customer-garments"]);
  });

  it("only asks embroidery jobs for a DST", () => {
    const dtf: JobFacts = { ...done, department: "dtf", hasDst: false };
    expect(checklist(dtf, settings()).find((check) => check.key === "digitized")?.state).toBe("not-needed");
    expect(isReady(dtf, settings())).toBe(true);
  });

  it("sends the logo to digitizing at the point the setting says", () => {
    const approvedOnly: JobFacts = { ...done, quoteStatus: "approved", paidAt: null, hasDst: false };
    expect(waitingOn(approvedOnly, settings({ digitizeAt: "paid" }))).toContain("digitize-after-payment");
    expect(waitingOn(approvedOnly, settings({ digitizeAt: "approved" }))).toContain("needs-dst");
  });

  it("can skip the proof for embroidery, never for DTF", () => {
    const noProof: JobFacts = { ...done, proofApprovedAt: null };
    expect(isReady(noProof, settings({ embroideryProofRequired: false }))).toBe(true);
    expect(isReady({ ...noProof, department: "dtf" }, settings({ embroideryProofRequired: false }))).toBe(false);
  });

  it("is never ready without a department", () => {
    expect(isReady({ ...done, department: null }, settings())).toBe(false);
  });
});

describe("phaseOf", () => {
  const none = { startedAt: null, doneAt: null };
  it("done beats running beats ready", () => {
    expect(phaseOf(done, { startedAt: "x", doneAt: "y" }, settings())).toBe("done");
    expect(phaseOf(done, { startedAt: "x", doneAt: null }, settings())).toBe("running");
    expect(phaseOf(done, none, settings())).toBe("ready");
    expect(phaseOf({ ...done, paidAt: null }, none, settings())).toBe("waiting");
  });
});

function job(changes: Partial<JobView>): JobView {
  return {
    id: "j",
    quoteId: "q",
    ref: "AAAAAA",
    customer: "Sample Co",
    title: "12 polos",
    due: null,
    department: "embroidery",
    assigneeId: null,
    assigneeName: null,
    confirmed: true,
    phase: "waiting",
    checks: [],
    waiting: [],
    startedAt: null,
    doneAt: null,
    ...changes,
  };
}

const TODAY = "2026-12-21";

describe("due dates", () => {
  it("is overdue only before today, and never once done", () => {
    expect(isOverdue(job({ due: "2026-12-20" }), TODAY)).toBe(true);
    expect(isOverdue(job({ due: TODAY }), TODAY)).toBe(false);
    expect(isOverdue(job({ due: "2026-12-20", phase: "done" }), TODAY)).toBe(false);
    expect(isOverdue(job({ due: "next Friday" }), TODAY)).toBe(false);
  });
  it("sorts soonest first, unreadable dates last", () => {
    const jobs = [job({ ref: "C", due: null }), job({ ref: "B", due: "2026-12-30" }), job({ ref: "A", due: "2026-12-22" }), job({ ref: "D", due: "ASAP" })];
    expect(jobs.sort(byDue).map((item) => item.ref)).toEqual(["A", "B", "C", "D"]);
  });
});

describe("matchesFilter", () => {
  const javiers = job({ department: "embroidery", assigneeId: "p-1" });
  it("filters by department and person", () => {
    expect(matchesFilter(javiers, { department: null, person: null })).toBe(true);
    expect(matchesFilter(javiers, { department: "dtf", person: null })).toBe(false);
    expect(matchesFilter(javiers, { department: "embroidery", person: "p-1" })).toBe(true);
    expect(matchesFilter(javiers, { department: null, person: "p-2" })).toBe(false);
  });
  it("can show jobs nobody has", () => {
    expect(matchesFilter(job({ assigneeId: null }), { department: null, person: "none" })).toBe(true);
    expect(matchesFilter(javiers, { department: null, person: "none" })).toBe(false);
  });
});

describe("Today", () => {
  const jobs = [
    job({ ref: "A", phase: "ready", due: "2026-12-19" }),
    job({ ref: "B", phase: "running" }),
    job({ ref: "C", phase: "waiting", waiting: ["unpaid", "proof"], confirmed: false }),
    job({ ref: "D", phase: "waiting", waiting: ["garments-not-ordered", "needs-dst"] }),
    job({ ref: "E", phase: "done", due: "2026-12-01", waiting: [] }),
  ];

  it("counts open, overdue, ready and waiting jobs", () => {
    expect(todayCounts(jobs, TODAY)).toEqual({ openJobs: 4, overdue: 1, ready: 2, running: 1, waiting: 2 });
  });

  it("lists what needs the office, leaving done jobs out", () => {
    const needs = needsYou(jobs);
    expect(needs.map((need) => [need.kind, need.jobs.map((item) => item.ref)])).toEqual([
      ["confirm", ["C"]],
      ["unpaid", ["C"]],
      ["garments", ["D"]],
      ["digitize", ["D"]],
      ["proof", ["C"]],
    ]);
  });

  it("gives each row one status", () => {
    expect(rowStatus(jobs[0]!, TODAY).label).toBe("Overdue");
    expect(rowStatus(jobs[1]!, TODAY).label).toBe("Running");
    expect(rowStatus(job({ phase: "ready" }), TODAY).label).toBe("Ready to run");
    expect(rowStatus(jobs[2]!, TODAY).label).toBe("Balance due");
    expect(rowStatus(job({ phase: "waiting", department: null }), TODAY).label).toBe("Pick a department");
  });
});
