import { describe, expect, it } from "vitest";

import { MAX_BATCH_BYTES, batchFiles, matchCandidate, parseCsv, planImport, type ImportCandidate, type KnownCustomer } from "./customer-import";

const HEADER = "Match,Folder,File,Same Day OS customer,Old system name,Old system company,Old system email,Old system phone,Why";
const plan = (lines: string[], files: Array<{ path: string; size: number }>) => planImport(parseCsv([HEADER, ...lines].join("\r\n")), files);

describe("parseCsv", () => {
  it("reads quotes, commas and line breaks inside quotes, and a leading byte-order mark", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi""\nthere"\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"\nthere']]);
  });
  it("reads semicolon and tab separated files", () => {
    expect(parseCsv("a;b\n1,5;2")).toEqual([["a", "b"], ["1,5", "2"]]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});

describe("planImport", () => {
  it("takes only rows marked Sure and groups them by email, ignoring case", () => {
    const result = plan(
      ["Sure,TDS,a.emb,,Jo,,Jo@x.com,,", "sure,TDS,b.DST,,Jo,TDS Co,jo@x.com,555,", "Possible,TDS,c.emb,,Jo,,jo@x.com,,", "No match,TDS,d.emb,,,,,,"],
      ["a.emb", "b.DST", "c.emb", "d.emb"].map((name) => ({ path: `TDS/${name}`, size: 5 })),
    );
    expect(result?.groups).toHaveLength(1);
    expect(result?.groups[0]?.files.map((file) => file.path)).toEqual(["TDS/a.emb", "TDS/b.DST"]);
    expect(result?.groups[0]?.candidate).toMatchObject({ email: "jo@x.com", company: "TDS Co", phone: "555" });
    expect(result?.notSure).toBe(2);
  });
  it("says why a Sure row can't be imported", () => {
    const result = plan(
      ["Sure,A,gone.emb,,J,,j@x.com,,", "Sure,A,x.DGT,,J,,j@x.com,,", "Sure,A,big.emb,,J,,j@x.com,,", "Sure,A,none.emb,,J,,,,", "Sure,A,ok.emb,,J,,j@x.com,,", "Sure,A,ok.emb,,K,,k@x.com,,"],
      [{ path: "A/x.DGT", size: 1 }, { path: "A/big.emb", size: 5 * 1024 * 1024 }, { path: "A/none.emb", size: 1 }, { path: "A/ok.emb", size: 1 }],
    );
    expect(result?.problems.map((item) => item.reason)).toEqual([
      "Not found in the folder", ".dgt files are not accepted", "Over 4 MB", "No customer or email in the spreadsheet", "Listed twice in the spreadsheet",
    ]);
    expect(result?.groups).toHaveLength(1);
  });
  it("finds accented names however the Mac stored them", () => {
    expect(plan(["Sure,Peña,é.emb,,J,,j@x.com,,"], [{ path: "Peña/é.emb".normalize("NFD"), size: 1 }])?.groups).toHaveLength(1);
  });
  it("refuses a spreadsheet with a missing column", () => {
    expect(planImport(parseCsv("Match,Folder\nSure,A"), [])).toBeNull();
  });
});

describe("batchFiles", () => {
  it("keeps every request under the size and count limits", () => {
    const files = [...Array.from({ length: 23 }, () => ({ size: 10 })), { size: MAX_BATCH_BYTES }, { size: 1 }];
    const batches = batchFiles(files);
    expect(batches.map((batch) => batch.length)).toEqual([10, 10, 3, 1, 1]);
    expect(batches.flat()).toEqual(files);
  });
});

describe("matchCandidate", () => {
  const known: KnownCustomer[] = [
    { id: "1", name: "Junior Robles", company: "Same Day Embroidery", email: "junior@x.com", phone: "909-555-0100" },
    { id: "2", name: "Nathalie", company: null, email: "nat@x.com", phone: null },
  ];
  const candidate = (extra: Partial<ImportCandidate>): ImportCandidate => ({ key: "k", current: null, name: null, company: null, email: null, phone: null, ...extra });

  it("finds a customer by the name in the spreadsheet", () => {
    expect(matchCandidate(candidate({ current: "Junior Robles / Same Day Embroidery" }), known)).toMatchObject({ status: "existing", customerId: "1" });
    expect(matchCandidate(candidate({ current: "Nathalie" }), known)).toMatchObject({ status: "existing", customerId: "2" });
    expect(matchCandidate(candidate({ current: "Nobody" }), known).status).toBe("blocked");
    expect(matchCandidate(candidate({ current: "Nathalie" }), [...known, { ...known[1]!, id: "3" }]).status).toBe("blocked");
  });
  it("uses the email when the name agrees, and asks when it does not", () => {
    expect(matchCandidate(candidate({ email: "JUNIOR@x.com", name: "junior  robles" }), known)).toMatchObject({ status: "existing", customerId: "1" });
    expect(matchCandidate(candidate({ email: "junior@x.com", name: "Max Valente", company: "Uranos" }), known)).toMatchObject({ status: "check", customerId: "1" });
  });
  it("asks when a new email comes with a known phone or name", () => {
    expect(matchCandidate(candidate({ email: "new@x.com", name: "Someone", phone: "+1 (909) 555-0100" }), known)).toMatchObject({ status: "check", customerId: null });
    expect(matchCandidate(candidate({ email: "new@x.com", name: "nathalie" }), known).status).toBe("check");
  });
  it("adds anyone else", () => {
    expect(matchCandidate(candidate({ email: "new@x.com", name: "Someone", phone: "123" }), known)).toMatchObject({ status: "new", customerId: null });
  });
});
