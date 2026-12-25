import { describe, expect, it } from "vitest";

import { addressKey, capRoom, classifyByKeywords, cleanField, firstNameFromCountyName, greetingFirstName, isFbnReportEmail, parseCsv, readFbnReport } from "./fbn";

// Made-up filings in the county's format. Real reports are never committed.
const HEADER =
  '"File Number","Filing Type","Document Type","Business Names","Business Address (Street)","Business Address (City)","Business Address (State)","Business Address (Zip)","Business Type","Recording Date","Expiration Date","Registrant Name","Registrant Type","Registrant Address (Street)","Registrant Address (City)","Registrant Address (State)","Registrant Address (Zip)"';
const SAMPLE = [
  HEADER,
  '"FBN20260000001","1","FBN","TEST ROOFING CO","100 MAIN ST","FONTANA","CA","92335","ID","12/18/2026","12/18/2031","DOE JOHN A",,,,,',
  '"FBN20260000002","1","FBN","ALPHA DOCUMENT SOLUTIONS","1 OAK ROAD","UPLAND","CA","91786","LC","12/18/2026","12/18/2031","ALPHA GROUP, LLC",,"1 OAK ROAD","UPLAND","CA","91786"',
  '"FBN20260000002","1","FBN","ALPHA NOTARY SOLUTIONS","1 OAK ROAD","UPLAND","CA","91786","LC","12/18/2026","12/18/2031","ALPHA GROUP, LLC",,"1 OAK ROAD","UPLAND","CA","91786"',
  '"FBN20260000003",,"FBNAB","GONE DENTAL LAB","5 ELM ST APT 0","HIGHLAND","CA","92346","CP","12/18/2026",,"ROE JANE",,,,,',
  '"FBN20260000003",,"FBNAB","GONE DENTAL LAB","5 ELM ST APT 0","HIGHLAND","CA","92346","CP","12/18/2026",,"ROE MARY",,,,,',
  '"FBN20260000004","1","FBN","SAM\uFFFDS TACOS  ","  7 PINE AVE  ","RIALTO","CA","92376","CP","12/18/2026","12/18/2031","LOPEZ  GARCIA MARIA",,,,,',
  '"FBN20260000004","1","FBN","SAM\uFFFDS TACOS","7 PINE AVE","RIALTO","CA","92376","CP","12/18/2026","12/18/2031","LOPEZ GARCIA PEDRO",,,,,',
  '"not a file","1","FBN","BROKEN","1 X","Y","CA","1","ID","",,"",,,,,',
  '"FBN20260000005","1","FBN","NO ZIP","1 X","Y","CA","","ID","",,"",,,,,',
].join("\r\n");

describe("parseCsv", () => {
  it("handles quotes, doubled quotes, commas and line breaks in fields", () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\n\n1,2,3,4\n')).toEqual([
      ["a", "b, c", 'say "hi"', "two\nlines"],
      ["1", "2", "3", "4"],
    ]);
  });
  it("drops a byte-order mark", () => {
    expect(parseCsv("\uFEFFx,y")).toEqual([["x", "y"]]);
  });
});

describe("cleanField", () => {
  it("turns the county's broken apostrophe back into one, and tidies spaces", () => {
    expect(cleanField("  GOD\uFFFDS   AUTO\u0007 ")).toBe("GOD'S AUTO");
    expect(cleanField("\uFFFD")).toBe("");
    expect(cleanField(undefined)).toBe("");
  });
});

describe("readFbnReport", () => {
  const report = readFbnReport(SAMPLE);

  it("combines rows by file number, keeping every name and owner once", () => {
    const alpha = report?.filings.find((filing) => filing.fileNumber === "FBN20260000002");
    expect(alpha?.businessNames).toEqual(["ALPHA DOCUMENT SOLUTIONS", "ALPHA NOTARY SOLUTIONS"]);
    expect(alpha?.owners).toHaveLength(1);
    const tacos = report?.filings.find((filing) => filing.fileNumber === "FBN20260000004");
    expect(tacos?.businessNames).toEqual(["SAM'S TACOS"]);
    expect(tacos?.street).toBe("7 PINE AVE");
    expect(tacos?.owners.map((owner) => owner.name)).toEqual(["LOPEZ GARCIA MARIA", "LOPEZ GARCIA PEDRO"]);
  });

  it("leaves out abandonments and bad rows, and counts them", () => {
    expect(report?.filings.map((filing) => filing.fileNumber)).toEqual(["FBN20260000001", "FBN20260000002", "FBN20260000004"]);
    expect(report?.abandonments).toBe(1);
    expect(report?.badRows).toBe(2);
  });

  it("reads the recording date", () => {
    expect(report?.filings[0]?.recordingDate).toBe("2026-12-18");
  });

  it("refuses a file that is not the FBN report", () => {
    expect(readFbnReport("name,email\nx,y")).toBeNull();
    expect(readFbnReport("")).toBeNull();
  });
});

describe("addressKey", () => {
  it("matches the same address typed two ways", () => {
    expect(addressKey("1315 W. Renaissance Parkway, Suite 870", "92376")).toBe(addressKey("1315 W RENAISSANCE PKWY #870", "92376-1234"));
    expect(addressKey("12325 MILLS AVE #21", "91710")).toBe(addressKey("12325 MILLS AVENUE UNIT 21", "91710"));
    expect(addressKey("26297 BASELINE ST APT 0", "92346")).toBe(addressKey("26297 Baseline Street", "92346"));
  });
  it("keeps different units and ZIPs apart", () => {
    expect(addressKey("1 MAIN ST #1", "92335")).not.toBe(addressKey("1 MAIN ST #2", "92335"));
    expect(addressKey("1 MAIN ST", "92335")).not.toBe(addressKey("1 MAIN ST", "92336"));
  });
  // The Do not mail list is keyed on addressKey, so these say which later filings an opt-out blocks.
  it("blocks the same address whatever its case, punctuation, spacing, suffix, direction or unit word", () => {
    const optedOut = addressKey("4821 North Example Avenue, Suite 12", "92399");
    for (const later of ["4821 N EXAMPLE AVE STE 12", "4821  n.  example   ave.  # 12", "4821 NORTH EXAMPLE AV UNIT 12", "4821 N Example Avenue Apt 12"]) {
      expect(addressKey(later, "92399-0001")).toBe(optedOut);
    }
    expect(addressKey("77 SAMPLE ROAD", "92398")).toBe(addressKey("77 Sample Rd.", "92398"));
  });
  it("handles odd characters in a street without crashing or matching a different street", () => {
    expect(addressKey("9 PLACEHOLDER\uFFFDS WAY", "92397")).toBe(addressKey("9 PLACEHOLDER'S WAY", "92397"));
    expect(addressKey("9 PLACEHOLDER\u0000 WAY", "92397")).toBe(addressKey("9 PLACEHOLDER WAY", "92397"));
    expect(addressKey("9 PLACEHOLDER WAY", "92397")).not.toBe(addressKey("19 PLACEHOLDER WAY", "92397"));
  });
  it("never lets an opt-out at one unit block a neighbour in another unit", () => {
    expect(addressKey("500 FICTION BLVD #A", "92396")).not.toBe(addressKey("500 FICTION BLVD #B", "92396"));
    expect(addressKey("500 FICTION BLVD SUITE 100", "92396")).not.toBe(addressKey("500 FICTION BLVD SUITE 1000", "92396"));
  });
  it("known limit: a street with no unit and the same street with a unit are different addresses", () => {
    expect(addressKey("500 FICTION BLVD", "92396")).not.toBe(addressKey("500 FICTION BLVD #A", "92396"));
  });
  it("known limit: spelled-out numbers, unmapped unit words and typos are not matched", () => {
    expect(addressKey("10 FIRST ST", "92395")).not.toBe(addressKey("10 1ST ST", "92395"));
    expect(addressKey("10 MAIN ST BLDG 2", "92395")).not.toBe(addressKey("10 MAIN ST #2", "92395"));
    expect(addressKey("10 MIAN ST", "92395")).not.toBe(addressKey("10 MAIN ST", "92395"));
  });
});

describe("firstNameFromCountyName", () => {
  it.each([
    ["QUIROZ IVAN", "Ivan"],
    ["DOE JOHN A", "John"],
    ["MEJIA SANCHEZ JORGE", "Jorge"],
    ["ZUNIGA MAYORGA LEO A", "Leo"],
    ["PEREZ LOPEZ CASSIA SUSANNA", "Cassia"],
    ["MORA DE WOYWOOD CYNTHIA M", "Cynthia"],
    ["SMITH JOHN MICHAEL", "John"],
    ["O'NEIL MARY-ANNE", "Mary-Anne"],
    ["SMITH JOHN JR", "John"],
  ])("%s gives %s", (name, first) => {
    expect(firstNameFromCountyName(name)).toBe(first);
  });

  it.each(["P.DIRECT, INC.", "PABLO & SONS CONSTRUCTION LLC", "GLA0007 LLC", "CHER", "GARCIA LOPEZ", "LOPEZ GARCIA PEREZ", "", "JOSÉ 😀"])("gives none for %j", (name) => {
    expect(firstNameFromCountyName(name)).toBeNull();
  });
});

describe("greetingFirstName", () => {
  it("uses no first name when the registrant is a company", () => {
    expect(greetingFirstName({ businessType: "LC", owners: [{ name: "QUIROZ IVAN", street: null, city: null, state: null, zip: null }] })).toBeNull();
  });
  it("uses the first owner whose first name can be told", () => {
    const owner = (name: string) => ({ name, street: null, city: null, state: null, zip: null });
    expect(greetingFirstName({ businessType: "CP", owners: [owner("ACME INC"), owner("TAN BUNMY")] })).toBe("Bunmy");
  });
});

describe("classifyByKeywords", () => {
  it.each([
    [["SUPERIOR ROOFING CONTRACTORS"], "pick"],
    [["PABLO & SONS CONCRETE COMPANY"], "pick"],
    [["QUEEN'S LOCKSMITH"], "pick"],
    [["FRANKLIN AUTO REPAIR"], "pick"],
    [["CHAPALA CAFE AND GRILL"], "pick"],
    [["MIKEL'S DONUTS & SUBS"], "pick"],
    [["FIRSTCHOICE MEDICAL TRANSIT"], "pick"],
    [["GREEN OLIVE SENIOR LIVING"], "pick"],
    [["TERMITEK TERMITE CO"], "pick"],
    [["INLAND EMPIRE FC"], "pick"],
    [["7-ELEVEN STORE 1234"], "skip"],
    [["ARCO AM PM"], "skip"],
    [["HOLIDAY INN EXPRESS ONTARIO"], "skip"],
    [["SUBWAY SANDWICHES"], "skip"],
    [["ABC HOLDINGS"], "skip"],
    [["SUNRISE REALTY"], "skip"],
    [["TRUE NORTH CONSULTING"], "skip"],
    [["IE INSURANCE SERVICES"], "skip"],
    [["LOGOS EMBROIDERY"], "skip"],
    [["INLAND SCREEN PRINTING"], "skip"],
    [["WELLVISORS"], "unclear"],
    [["EDWARD GRAVES & ASSOCIATES"], "unclear"],
  ])("%j is %s", (names, decision) => {
    expect(classifyByKeywords(names).decision).toBe(decision);
  });

  it("lets a skip win over a pick, and gives a reason", () => {
    expect(classifyByKeywords(["JIFFY LUBE AUTO SERVICE"])).toEqual({ decision: "skip", reason: "national chain or franchise" });
    expect(classifyByKeywords(["ROOFING INVESTMENTS"]).decision).toBe("skip");
    expect(classifyByKeywords(["SUPERIOR ROOFING"]).reason).toBe("trade or field crew");
  });
});

describe("capRoom", () => {
  const base = { wanted: 10, sentToday: 0, dailyCap: 15, spentThisMonthCents: 0, monthlyCapCents: 15000, costCents: 100 };
  it("allows the whole batch under both caps", () => {
    expect(capRoom(base)).toEqual({ allowed: 10, stoppedBy: null });
  });
  it("stops at the daily cap", () => {
    expect(capRoom({ ...base, sentToday: 12 })).toEqual({ allowed: 3, stoppedBy: "daily" });
  });
  it("stops at the monthly spend cap", () => {
    expect(capRoom({ ...base, spentThisMonthCents: 14750 })).toEqual({ allowed: 2, stoppedBy: "monthly" });
  });
  it("sends nothing without a known cost", () => {
    expect(capRoom({ ...base, costCents: 0 }).allowed).toBe(0);
  });
});

describe("isFbnReportEmail", () => {
  it("matches only the county's sender and subject", () => {
    expect(isFbnReportEmail("ERHelpDesk@arc.sbcounty.gov", "FBN Listing from San Bernardino  County")).toBe(true);
    expect(isFbnReportEmail("someone@example.com", "FBN Listing from San Bernardino  County")).toBe(false);
    expect(isFbnReportEmail("erhelpdesk@arc.sbcounty.gov", "Re: FBN Listing from San Bernardino County")).toBe(false);
  });
});
