/**
 * Reads the JSON QuickBooks Online returns for a Profit and Loss report (summarized by month) and for an
 * account query, and turns it into the few numbers the Finance tab shows. Pure: no network, no secrets.
 *
 * Report shape (QuickBooks Online Accounting API, reports/ProfitAndLoss): Columns.Column lists the columns
 * (the first is the account name, the last is "Total"); Rows.Row holds sections with a `group`
 * ("Income", "COGS", "GrossProfit", "Expenses", "NetOperatingIncome", "OtherIncome", "OtherExpenses",
 * "NetOtherIncome", "NetIncome"), each with a Summary row of totals. Money comes as strings; "" means none.
 */

export interface ReportPeriod {
  label: string;
  start: string | null;
  end: string | null;
}

export type CostGroup = "COGS" | "Expenses" | "OtherExpenses";

export interface CostCategory {
  name: string;
  group: CostGroup;
  total: number;
}

export interface ProfitAndLoss {
  basis: string | null;
  start: string | null;
  end: string | null;
  noData: boolean;
  /** One per month, without the Total column. */
  periods: ReportPeriod[];
  /** Each series has one value per period. */
  income: number[];
  cogs: number[];
  grossProfit: number[];
  expenses: number[];
  otherIncome: number[];
  otherExpenses: number[];
  netIncome: number[];
  totals: { income: number; cogs: number; grossProfit: number; expenses: number; otherIncome: number; otherExpenses: number; netIncome: number };
  /** Top-level cost lines (parent accounts with their sub-accounts rolled in), largest first. */
  costCategories: CostCategory[];
}

export type AccountKind = "bank" | "card";

export interface AccountBalance {
  name: string;
  kind: AccountKind;
  /** For a bank account, money in it. For a card, what is owed on it (positive). */
  balance: number;
}

const isObj = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** "1,234.50", "-12.00" or "" to a number; "" and anything unreadable count as 0. */
export function amount(value: unknown): number {
  const cleaned = text(value).replaceAll(",", "").trim();
  if (cleaned === "") return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function colValues(row: unknown): string[] {
  return list(isObj(row) ? row.ColData : undefined).map((cell) => (isObj(cell) ? text(cell.value) : ""));
}

function meta(column: Record<string, unknown>, name: string): string | null {
  const found = list(column.MetaData).find((entry) => isObj(entry) && entry.Name === name);
  return isObj(found) ? text(found.Value) || null : null;
}

/** Walks every row, sections included, in order. */
function sections(rows: unknown): Array<Record<string, unknown>> {
  return list(isObj(rows) ? rows.Row : undefined).filter(isObj);
}

export function parseProfitAndLoss(report: unknown): ProfitAndLoss {
  const root = isObj(report) ? report : {};
  const header = isObj(root.Header) ? root.Header : {};
  const options = list(header.Option);
  const noData = options.some((option) => isObj(option) && option.Name === "NoReportData" && text(option.Value) === "true");

  const columns = list(isObj(root.Columns) ? root.Columns.Column : undefined).filter(isObj);
  // Column 0 is the account name. The last is Total when the report is split by month.
  const moneyColumns = columns.slice(1);
  const totalIndex = moneyColumns.findIndex((column) => text(column.ColTitle).trim().toLowerCase() === "total");
  const periodIndexes = moneyColumns.map((_, index) => index).filter((index) => index !== totalIndex);
  const periods: ReportPeriod[] = periodIndexes.map((index) => ({
    label: text(moneyColumns[index]?.ColTitle) || `Column ${index + 1}`,
    start: meta(moneyColumns[index] ?? {}, "StartDate"),
    end: meta(moneyColumns[index] ?? {}, "EndDate"),
  }));
  const pick = (values: string[], index: number) => amount(values[index + 1]);
  const totalOf = (values: string[]) => (totalIndex >= 0 ? pick(values, totalIndex) : periodIndexes.reduce((sum, index) => sum + pick(values, index), 0));
  const series = (values: string[]) => periodIndexes.map((index) => pick(values, index));

  const summaryByGroup = new Map<string, string[]>();
  const costCategories: CostCategory[] = [];
  for (const section of sections(root.Rows)) {
    const group = text(section.group);
    if (!group) continue;
    summaryByGroup.set(group, colValues(section.Summary));
    if (group === "COGS" || group === "Expenses" || group === "OtherExpenses") {
      for (const child of sections(section.Rows)) {
        const isSection = text(child.type) === "Section";
        const name = (isSection ? colValues(child.Header)[0] : colValues(child)[0]) ?? "";
        const values = isSection ? colValues(child.Summary) : colValues(child);
        const total = totalOf(values);
        if (name.trim() && total !== 0) costCategories.push({ name: name.trim(), group, total });
      }
    }
  }
  costCategories.sort((a, b) => b.total - a.total);

  const empty = periodIndexes.map(() => 0);
  const seriesFor = (group: string) => {
    const values = summaryByGroup.get(group);
    return values ? series(values) : empty;
  };
  const totalFor = (group: string) => {
    const values = summaryByGroup.get(group);
    return values ? totalOf(values) : 0;
  };

  return {
    basis: text(header.ReportBasis) || null,
    start: text(header.StartPeriod) || null,
    end: text(header.EndPeriod) || null,
    noData,
    periods,
    income: seriesFor("Income"),
    cogs: seriesFor("COGS"),
    grossProfit: seriesFor("GrossProfit"),
    expenses: seriesFor("Expenses"),
    otherIncome: seriesFor("OtherIncome"),
    otherExpenses: seriesFor("OtherExpenses"),
    netIncome: seriesFor("NetIncome"),
    totals: {
      income: totalFor("Income"),
      cogs: totalFor("COGS"),
      grossProfit: totalFor("GrossProfit"),
      expenses: totalFor("Expenses"),
      otherIncome: totalFor("OtherIncome"),
      otherExpenses: totalFor("OtherExpenses"),
      netIncome: totalFor("NetIncome"),
    },
    costCategories,
  };
}

/** Bank and credit card accounts from `select * from Account`, inactive ones left out. */
export function parseAccountBalances(response: unknown): AccountBalance[] {
  const query = isObj(response) && isObj(response.QueryResponse) ? response.QueryResponse : {};
  const balances: AccountBalance[] = [];
  for (const account of list(query.Account).filter(isObj)) {
    if (account.Active === false) continue;
    const type = text(account.AccountType);
    const kind: AccountKind | null = type === "Bank" ? "bank" : type === "Credit Card" ? "card" : null;
    if (kind === null) continue;
    balances.push({ name: text(account.Name).trim() || "Unnamed account", kind, balance: amount(account.CurrentBalance) });
  }
  return balances.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "bank" ? -1 : 1));
}

/** Gross profit as a percent of income, or null when there is no income. */
export function marginPercent(part: number, income: number): number | null {
  return income > 0 ? (part / income) * 100 : null;
}
