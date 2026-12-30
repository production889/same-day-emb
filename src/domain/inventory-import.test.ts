import { describe, expect, it } from "vitest";

import { importNotes, importTotals, isReady, matchKey, parseCsv, readCondition, readImportFile, type ImportRow } from "./inventory-import";

const HEADER = "source_ref,category,style,brand,color,size,qty,condition,location,use_for,notes,hold";
const file = (...lines: string[]) => [HEADER, ...lines].join("\n");
const rowsOf = (text: string): ImportRow[] => {
  const read = readImportFile(text);
  if (!("rows" in read)) throw new Error(`file refused: ${read.problem}`);
  return read.rows;
};
const only = (line: string): ImportRow => {
  const [row] = rowsOf(file(line));
  if (row === undefined) throw new Error("no row");
  return row;
};

describe("reading CSV", () => {
  it("reads quoted values, doubled quotes, CRLF and a BOM", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });

  it("refuses a file it can't read safely rather than guess where values end", () => {
    expect(parseCsv('a,b\n"open,1')).toBeNull();
    expect(parseCsv('a,b\nx"y,1')).toBeNull();
    expect(readImportFile(file('"IMG_1 row 1,Shirt'))).toEqual({ problem: "bad-quotes" });
  });

  it("refuses a file with letters it couldn't read instead of saving them garbled", () => {
    expect(readImportFile(file("SYN_1 row 1,Shirt,EX-10\uFFFD,Synbrand,Black,L,1,New,Box 1,,,"))).toEqual({ problem: "not-utf8" });
  });

  it("needs the required columns and refuses unknown or repeated ones", () => {
    expect(readImportFile("category,color,size,qty\nShirt,Black,L,1")).toEqual({ problem: "missing-columns" });
    expect(readImportFile(`${HEADER},price\n`)).toEqual({ problem: "unknown-columns" });
    expect(readImportFile("source_ref,category,color,size,qty,condition,qty\n")).toEqual({ problem: "repeated-columns" });
    expect(readImportFile(HEADER)).toEqual({ problem: "no-rows" });
    expect(readImportFile("  ")).toEqual({ problem: "empty" });
  });

  it("takes the sheet's own header names", () => {
    const rows = rowsOf("Ref,Category,Item / Product,Brand,Color,Size,Qty,Condition,Box,Use For,Notes\nIMG_1 row 1,SHIRT,EX35Ø,sport tek,BLK,XL,2,New,box #18,,");
    expect(rows[0]?.fields).toMatchObject({ category: "Shirt", style: "EX350", brand: "Sport-Tek", color: "Black", size: "XL", qty: 2, condition: "new", location: "Box 18" });
    expect(isReady(rows[0] as ImportRow)).toBe(true);
  });
});

describe("one row", () => {
  it("is ready when every required field is written and readable", () => {
    const row = only("SYN_1 row 4,POLO,TEST101,OGIO,TEAL,XL,2,NEW,Box #71,,From count sheet SYN_1 row 4,");
    expect(row.holds).toEqual([]);
    expect(row.fields).toMatchObject({ category: "Polo", brand: "OGIO", qty: 2, condition: "new", location: "Box 71", notes: "From count sheet SYN_1 row 4" });
  });

  it("keeps a written zero as 0", () => {
    expect(only("IMG_1 row 2,Shirt,,Gildan,Black,L,0,New,Box 2,,,").fields?.qty).toBe(0);
  });

  it("holds a blank or unclear quantity instead of guessing", () => {
    expect(only("IMG_1 row 3,Shirt,,Gildan,Black,L,,New,Box 2,,,").holds).toContain("qty-blank");
    for (const qty of ["11?", "2.5", "-1", "1 or 11", "lots"]) expect(only(`IMG_1 row 3,Shirt,,Gildan,Black,L,${qty},New,Box 2,,,`).holds).toContain("qty-unclear");
  });

  it("never takes a blank condition as New; Not recorded must be written", () => {
    const blank = only("IMG_1 row 4,Hoodie,,Gildan,Gray,M,1,,Box 3,,,");
    expect(blank.holds).toContain("condition-blank");
    expect(blank.fields).toBeNull();
    expect(only("IMG_1 row 4,Hoodie,,Gildan,Gray,M,1,Not recorded,Box 3,,,").fields?.condition).toBe("unknown");
    expect(only("IMG_1 row 4,Hoodie,,Gildan,Gray,M,1,like new,Box 3,,,").holds).toContain("condition-unclear");
    expect(["new", "Washed", "DAMAGED", "unknown", "Not recorded"].map(readCondition)).toEqual(["new", "washed", "damaged", "unknown", "unknown"]);
  });

  it("holds New or Not recorded when the row mentions washed, a stain or damage", () => {
    expect(only("IMG_1 row 5,Shirt,,,BLACK WASHED,L,1,New,Box 2,,,").holds).toContain("condition-conflict");
    expect(only("IMG_1 row 5,Shirt,,Gildan,Black,L,1,Not recorded,Box 2,,stain on collar,").holds).toContain("condition-conflict");
    expect(only("IMG_1 row 5,Shirt,,Gildan,Black,L,1,Washed,Box 2,,WASHED,").holds).toEqual([]);
    expect(only("IMG_1 row 5,Shirt,,Gildan,Black,L,1,Damaged,Box 2,,stain on collar,").holds).toEqual([]);
  });

  it("holds arrows, ditto marks and question marks written in place of a value", () => {
    for (const style of ["(arrow from NL3600 on row 7)", "↓", '""""', "same as above", "J717?"]) {
      const value = style.includes('"') ? `"${style}"` : style;
      expect(only(`IMG_1 row 6,Shirt,${value},Gildan,Black,L,1,New,Box 2,,,`).holds).toContain("reference-not-value");
    }
    expect(only("IMG_1 row 6,Shirt,,PRC?,Black,L,1,New,Box 2,,,").holds).toContain("reference-not-value");
  });

  it("holds a row missing what the sheet always has", () => {
    expect(only(",Shirt,,Gildan,Black,L,1,New,Box 2,,,").holds).toContain("no-source-ref");
    expect(only("IMG_1 row 7,,,Gildan,Black,L,1,New,Box 2,,,").holds).toContain("no-category");
    expect(only("IMG_1 row 7,Shirt,,Gildan,,L,1,New,Box 2,,,").holds).toContain("no-color");
    expect(only("IMG_1 row 7,Shirt,,Gildan,Black,,1,New,Box 2,,,").holds).toContain("no-size");
  });

  it("holds a row the file marks held, or with values past the last column", () => {
    const held = only("IMG_1 row 8,Shirt,,Gildan,Black,L,1,New,Box 2,,,possible recount of Box 19");
    expect(held.holds).toEqual(["held-in-file"]);
    expect(held.heldNote).toBe("possible recount of Box 19");
    expect(only("IMG_1 row 8,Shirt,,Gildan,Black,L,1,New,Box 2,,,,extra").holds).toContain("held-in-file");
  });

  it("holds a value that Inventory would cut short", () => {
    expect(only(`IMG_1 row 9,Shirt,,Gildan,${"Very ".repeat(10)}black,L,1,New,Box 2,,,`).holds).toContain("too-long");
    expect(only(`IMG_1 row 9,Shirt,,Gildan,Black,L,1,New,Box 2,,${"x".repeat(299)},`).holds).toContain("too-long");
  });

  it("keeps N/A and No size as written and notes a size the app rewrites", () => {
    expect(only("IMG_1 row 10,Tote,,,Pink,N/A,1,New,Box 3,,,").fields?.size).toBe("N/A");
    expect(only("IMG_1 row 10,Apron,,,Black,NO SIZE,1,New,Box 3,,,").fields?.size).toBe("No size");
    const youth = only("IMG_1 row 11,Shirt,PC54Y,Port & Co,Black,YOUTH M,2,New,Box 3,,,");
    expect(youth.fields).toMatchObject({ size: "Youth M", notes: 'Source IMG_1 row 11; size written "YOUTH M"' });
  });
});

describe("the whole file", () => {
  it("holds rows that repeat a source, or the same item, size and box", () => {
    const rows = rowsOf(
      file(
        "SYN_2 row 8,Poly shirt,TEX35Ø,Sport-Tek,BLK,S,7,Not recorded,Box #79,,,",
        "SYN_3 row 8,POLY SHIRT,TEX350,sport tek,black,s,7,Not recorded,box 79,,,",
        "SYN_3 row 9,Polo,TK110,Port Authority,Black,L,5,New,Box 79,,,",
        "SYN_3 row 9,Polo,TK110,Port Authority,Black,XL,6,New,Box 79,,,",
        "SYN_4 row 1,Shirt,,Gildan,Black,L,2,New,Box 81,,,",
      ),
    );
    expect(rows.map((row) => row.holds)).toEqual([["same-in-file"], ["same-in-file"], ["source-ref-repeated"], ["source-ref-repeated"], []]);
  });

  it("counts ready and held rows and pieces", () => {
    const rows = rowsOf(file("A1,Shirt,,G,Black,L,3,New,Box 1,,,", "A2,Shirt,,G,Black,M,0,Not recorded,Box 1,,,", "A3,Shirt,,G,Black,S,,New,Box 1,,,", "A4,Shirt,,G,Black,XL,5,,Box 1,,,"));
    expect(importTotals(rows)).toMatchObject({ rows: 4, ready: 2, readyPieces: 3, readyNotRecorded: 1, readyZero: 1, held: 2, heldPieces: 5 });
  });

  it("refuses a file that is too big", () => {
    expect(readImportFile(file(`A1,Shirt,,G,Black,L,1,New,Box 1,,${"x".repeat(1_000_001)},`))).toEqual({ problem: "too-big" });
  });

  it("matches the same item whatever the case or spacing, but not another size or box", () => {
    const base = { category: "Shirt", style: "EX350", brand: "Sport-Tek", color: "Black", size: "L", location: "Box 19" };
    expect(matchKey(base)).toBe(matchKey({ ...base, style: "ex350 ", color: "BLACK" }));
    expect(matchKey(base)).not.toBe(matchKey({ ...base, size: "XL" }));
    expect(matchKey(base)).not.toBe(matchKey({ ...base, location: "Box 29" }));
  });

  it("adds the source to the notes only when they don't already name it", () => {
    expect(importNotes("From count sheet SYN_1 row 1", "SYN_1 row 1", "M", "M")).toBe("From count sheet SYN_1 row 1");
    expect(importNotes("", "SYN_1 row 1", "XXL", "2XL")).toBe('Source SYN_1 row 1; size written "XXL"');
  });
});
