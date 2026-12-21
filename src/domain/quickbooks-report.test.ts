import { describe, expect, it } from "vitest";

import { amount, marginPercent, parseAccountBalances, parseProfitAndLoss } from "./quickbooks-report";

/** A made-up report in the shape QuickBooks returns: two months and a Total column. */
const cells = (...values: string[]) => ({ ColData: values.map((value) => ({ value })) });
const month = (title: string, start: string, end: string) => ({
  ColTitle: title,
  ColType: "Money",
  MetaData: [
    { Name: "StartDate", Value: start },
    { Name: "EndDate", Value: end },
  ],
});
const REPORT = {
  Header: { ReportBasis: "Accrual", StartPeriod: "2026-01-01", EndPeriod: "2026-02-28" },
  Columns: { Column: [{ ColTitle: "", ColType: "Account" }, month("Jan 2026", "2026-01-01", "2026-01-31"), month("Feb 2026", "2026-02-01", "2026-02-28"), { ColTitle: "Total", ColType: "Money" }] },
  Rows: {
    Row: [
      {
        type: "Section",
        group: "Income",
        Header: cells("Income", "", "", ""),
        Rows: { Row: [{ type: "Data", ...cells("Sales", "1,000.00", "500.00", "1,500.00") }] },
        Summary: cells("Total Income", "1,000.00", "500.00", "1,500.00"),
      },
      {
        type: "Section",
        group: "COGS",
        Rows: {
          Row: [
            {
              type: "Section",
              Header: cells("Cost of goods sold", "", "", ""),
              Rows: { Row: [{ type: "Data", ...cells("Blanks", "300.00", "100.00", "400.00") }] },
              Summary: cells("Total Cost of goods sold", "300.00", "100.00", "400.00"),
            },
          ],
        },
        Summary: cells("Total Cost of Goods Sold", "300.00", "100.00", "400.00"),
      },
      { type: "Section", group: "GrossProfit", Summary: cells("Gross Profit", "700.00", "400.00", "1,100.00") },
      {
        type: "Section",
        group: "Expenses",
        Rows: {
          Row: [
            { type: "Data", ...cells("Rent", "200.00", "200.00", "400.00") },
            { type: "Data", ...cells("Meals", "", "20.00", "20.00") },
            { type: "Data", ...cells("Unused", "", "", "") },
          ],
        },
        Summary: cells("Total Expenses", "200.00", "220.00", "420.00"),
      },
      { type: "Section", group: "NetIncome", Summary: cells("Net Income", "500.00", "180.00", "680.00") },
    ],
  },
};

describe("parseProfitAndLoss", () => {
  const pnl = parseProfitAndLoss(REPORT);

  it("reads the months without the Total column", () => {
    expect(pnl.periods).toEqual([
      { label: "Jan 2026", start: "2026-01-01", end: "2026-01-31" },
      { label: "Feb 2026", start: "2026-02-01", end: "2026-02-28" },
    ]);
    expect(pnl.basis).toBe("Accrual");
  });

  it("reads each section's monthly totals and the year total", () => {
    expect(pnl.income).toEqual([1000, 500]);
    expect(pnl.cogs).toEqual([300, 100]);
    expect(pnl.expenses).toEqual([200, 220]);
    expect(pnl.netIncome).toEqual([500, 180]);
    expect(pnl.totals).toMatchObject({ income: 1500, cogs: 400, grossProfit: 1100, expenses: 420, netIncome: 680 });
  });

  it("gives zeros for sections the report left out", () => {
    expect(pnl.otherIncome).toEqual([0, 0]);
    expect(pnl.totals.otherExpenses).toBe(0);
  });

  it("lists top-level cost lines largest first, rolling sub-accounts into their parent and skipping empty ones", () => {
    expect(pnl.costCategories).toEqual([
      { name: "Cost of goods sold", group: "COGS", total: 400 },
      { name: "Rent", group: "Expenses", total: 400 },
      { name: "Meals", group: "Expenses", total: 20 },
    ]);
  });

  it("notices a report with no data and survives nonsense", () => {
    expect(parseProfitAndLoss({ Header: { Option: [{ Name: "NoReportData", Value: "true" }] } }).noData).toBe(true);
    expect(parseProfitAndLoss(null).periods).toEqual([]);
  });
});

describe("parseAccountBalances", () => {
  it("keeps active bank and card accounts, banks first", () => {
    const response = {
      QueryResponse: {
        Account: [
          { Name: "Visa", AccountType: "Credit Card", CurrentBalance: 250.5, Active: true },
          { Name: "Checking", AccountType: "Bank", CurrentBalance: 1200, Active: true },
          { Name: "Old savings", AccountType: "Bank", CurrentBalance: 0, Active: false },
          { Name: "Sales", AccountType: "Income", CurrentBalance: 0, Active: true },
        ],
      },
    };
    expect(parseAccountBalances(response)).toEqual([
      { name: "Checking", kind: "bank", balance: 1200 },
      { name: "Visa", kind: "card", balance: 250.5 },
    ]);
  });
});

describe("helpers", () => {
  it("reads QuickBooks amounts", () => {
    expect(amount("1,234.56")).toBe(1234.56);
    expect(amount("-12.00")).toBe(-12);
    expect(amount("")).toBe(0);
    expect(amount("n/a")).toBe(0);
  });
  it("works out a margin only when there is income", () => {
    expect(marginPercent(50, 200)).toBe(25);
    expect(marginPercent(50, 0)).toBeNull();
  });
});
