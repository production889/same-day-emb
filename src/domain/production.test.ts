import { describe, expect, it } from "vitest";

import {
  BLOCKERS,
  BLOCKER_LABELS,
  DEFAULT_SETTINGS,
  REASON_BLOCKER,
  blockerCounts,
  blockersOf,
  byDue,
  checklist,
  isBlocker,
  isOverdue,
  isReady,
  matchesBlocker,
  matchesFilter,
  needsYou,
  phaseOf,
  rowStatus,
  shortName,
  suggestDepartment,
  suggestPerson,
  todayCounts,
  waitingOn,
  type Blocker,
  type Department,
  type JobFacts,
  type JobView,
  type ProductionSettings,
  type WaitingReason,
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

describe("blocker filter", () => {
  const ALL_REASONS: WaitingReason[] = [
    "unpaid",
    "garments-not-ordered",
    "garments-ordered",
    "customer-garments",
    "digitize-after-payment",
    "needs-dst",
    "proof",
  ];
  const CHOICES: (Blocker | null)[] = [null, "payment", "garments", "artwork"];

  // Waiting reasons from the real checklist where possible, so the filter sees what the floor sees.
  const embUnpaidNoDst: JobFacts = { ...done, paidAt: null, quoteStatus: "approved", hasDst: false };
  const dtfNoGarmentsNoProof: JobFacts = { ...done, department: "dtf", hasDst: false, garmentsReceivedAt: null, garmentsOrderedAt: null, proofApprovedAt: null };
  const noDepartment: JobFacts = { ...done, department: null };

  const jobs: JobView[] = [
    // unpaid + digitize-after-payment: payment and artwork
    job({ ref: "E1", department: "embroidery", assigneeId: "p-1", waiting: waitingOn(embUnpaidNoDst, settings()) }),
    // garments-not-ordered + proof: garments and artwork
    job({ ref: "D1", department: "dtf", assigneeId: "p-2", waiting: waitingOn(dtfNoGarmentsNoProof, settings()) }),
    // all three kinds
    job({ ref: "E2", department: "embroidery", assigneeId: null, waiting: ["unpaid", "garments-ordered", "needs-dst"] }),
    // payment only
    job({ ref: "D2", department: "dtf", assigneeId: null, waiting: ["unpaid"] }),
    // garments only, two garments reasons
    job({ ref: "E3", department: "embroidery", assigneeId: "p-2", waiting: ["customer-garments", "garments-not-ordered"] }),
    // artwork only
    job({ ref: "D3", department: "dtf", assigneeId: "p-1", waiting: ["proof"] }),
    // waiting with no department picked, so no reasons
    job({ ref: "N1", department: null, assigneeId: null, waiting: waitingOn(noDepartment, settings()) }),
    // not waiting, even with stale reasons
    job({ ref: "R1", phase: "ready", department: "embroidery", assigneeId: "p-1", waiting: [] }),
    job({ ref: "R2", phase: "running", department: "dtf", assigneeId: "p-2", waiting: ["unpaid"] }),
    job({ ref: "R3", phase: "done", department: "embroidery", assigneeId: null, waiting: ["proof", "garments-ordered"] }),
  ];
  const refs = (list: readonly JobView[]) => list.map((item) => item.ref);
  const shown = (list: readonly JobView[], blocker: Blocker | null) => refs(list.filter((item) => matchesBlocker(item, blocker)));
  const mine = (department: Department | null, person: string | null) => jobs.filter((item) => matchesFilter(item, { department, person }));

  it("builds fixtures from the real checklist", () => {
    expect(jobs[0]!.waiting).toEqual(["unpaid", "digitize-after-payment"]);
    expect(jobs[1]!.waiting).toEqual(["garments-not-ordered", "proof"]);
    expect(jobs[6]!.waiting).toEqual([]);
    expect(isReady(noDepartment, settings())).toBe(false);
  });

  it("maps every waiting reason to its kind", () => {
    expect(REASON_BLOCKER).toEqual({
      unpaid: "payment",
      "garments-not-ordered": "garments",
      "garments-ordered": "garments",
      "customer-garments": "garments",
      "digitize-after-payment": "artwork",
      "needs-dst": "artwork",
      proof: "artwork",
    });
    for (const reason of ALL_REASONS) expect(blockersOf({ waiting: [reason] })).toEqual([REASON_BLOCKER[reason]]);
    expect(BLOCKERS).toEqual(["payment", "garments", "artwork"]);
    expect(Object.keys(BLOCKER_LABELS).sort()).toEqual([...BLOCKERS].sort());
  });

  it("lists each kind once, payment then garments then artwork", () => {
    expect(blockersOf({ waiting: ["proof", "needs-dst", "garments-ordered", "customer-garments", "unpaid"] })).toEqual(["payment", "garments", "artwork"]);
    expect(blockersOf({ waiting: ["proof", "unpaid"] })).toEqual(["payment", "artwork"]);
    expect(blockersOf({ waiting: [] })).toEqual([]);
    expect(blockersOf({ waiting: ALL_REASONS })).toEqual(["payment", "garments", "artwork"]);
  });

  it("accepts only the three kinds", () => {
    for (const kind of BLOCKERS) expect(isBlocker(kind)).toBe(true);
    for (const value of ["all", "", undefined, null, "Payment", "proof", ["payment"], 1, {}]) expect(isBlocker(value)).toBe(false);
  });

  it("shows every waiting job under All, including one with no department", () => {
    expect(shown(jobs, null)).toEqual(["E1", "D1", "E2", "D2", "E3", "D3", "N1"]);
  });

  it("shows each kind on its own, with multi-blocker jobs under each of theirs", () => {
    expect(shown(jobs, "payment")).toEqual(["E1", "E2", "D2"]);
    expect(shown(jobs, "garments")).toEqual(["D1", "E2", "E3"]);
    expect(shown(jobs, "artwork")).toEqual(["E1", "D1", "E2", "D3"]);
  });

  it("never matches jobs that aren't waiting", () => {
    for (const item of jobs.filter((j) => j.phase !== "waiting")) for (const blocker of CHOICES) expect(matchesBlocker(item, blocker)).toBe(false);
  });

  it("keeps a waiting job with no reasons under All only", () => {
    const bare = job({ department: null, waiting: [] });
    expect(matchesBlocker(bare, null)).toBe(true);
    for (const kind of BLOCKERS) expect(matchesBlocker(bare, kind)).toBe(false);
  });

  it("counts waiting jobs, a multi-blocker job under each kind and once per kind", () => {
    expect(blockerCounts(jobs)).toEqual({ all: 7, payment: 3, garments: 3, artwork: 4 });
    expect(blockerCounts([job({ waiting: ["garments-ordered", "customer-garments"] })])).toEqual({ all: 1, payment: 0, garments: 1, artwork: 0 });
    expect(blockerCounts([])).toEqual({ all: 0, payment: 0, garments: 0, artwork: 0 });
    expect(blockerCounts(jobs.filter((j) => j.phase !== "waiting"))).toEqual({ all: 0, payment: 0, garments: 0, artwork: 0 });
  });

  it("combines with the department filter", () => {
    expect(shown(mine("embroidery", null), "payment")).toEqual(["E1", "E2"]);
    expect(shown(mine("embroidery", null), "garments")).toEqual(["E2", "E3"]);
    expect(shown(mine("dtf", null), "artwork")).toEqual(["D1", "D3"]);
    expect(shown(mine("dtf", null), "garments")).toEqual(["D1"]);
    expect(blockerCounts(mine("dtf", null))).toEqual({ all: 3, payment: 1, garments: 1, artwork: 2 });
  });

  it("combines with the person filter, including nobody", () => {
    expect(shown(mine(null, "p-1"), "payment")).toEqual(["E1"]);
    expect(shown(mine(null, "p-1"), "artwork")).toEqual(["E1", "D3"]);
    expect(shown(mine(null, "p-2"), "garments")).toEqual(["D1", "E3"]);
    expect(shown(mine(null, "none"), null)).toEqual(["E2", "D2", "N1"]);
    expect(shown(mine(null, "none"), "payment")).toEqual(["E2", "D2"]);
    expect(shown(mine(null, "none"), "artwork")).toEqual(["E2"]);
    expect(blockerCounts(mine(null, "none"))).toEqual({ all: 3, payment: 2, garments: 1, artwork: 1 });
  });

  it("combines department, person and kind", () => {
    expect(shown(mine("embroidery", "p-2"), "garments")).toEqual(["E3"]);
    expect(shown(mine("embroidery", "p-2"), "payment")).toEqual([]);
    expect(shown(mine("dtf", "none"), "payment")).toEqual(["D2"]);
    expect(shown(mine("embroidery", "none"), "artwork")).toEqual(["E2"]);
    expect(blockerCounts(mine("embroidery", "p-2"))).toEqual({ all: 1, payment: 0, garments: 1, artwork: 0 });
  });

  it("counts match the list each choice shows, for every combination", () => {
    for (const department of [null, "embroidery", "dtf"] as const) {
      for (const person of [null, "p-1", "p-2", "none"]) {
        const list = mine(department, person);
        const counts = blockerCounts(list);
        for (const blocker of CHOICES) {
          const visible = list.filter((item) => matchesBlocker(item, blocker));
          expect(counts[blocker ?? "all"]).toBe(visible.length);
          for (const item of visible) expect(matchesFilter(item, { department, person })).toBe(true);
          if (blocker !== null) for (const item of visible) expect(matchesBlocker(item, null)).toBe(true);
        }
      }
    }
  });
});
