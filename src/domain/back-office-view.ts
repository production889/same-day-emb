/**
 * Which look a person has chosen for the back office. "standard" is the Same Day OS look everyone starts with;
 * "deco" lays the same pages out after the DecoNetwork Business Hub screens the owner supplied. The choice only
 * changes how pages look: every page, action and count is the same in both.
 */
export const BACK_OFFICE_VIEWS = ["standard", "deco"] as const;
export type BackOfficeView = (typeof BACK_OFFICE_VIEWS)[number];

export const DEFAULT_BACK_OFFICE_VIEW: BackOfficeView = "standard";

export const BACK_OFFICE_VIEW_LABELS: Record<BackOfficeView, string> = {
  standard: "Same Day OS view",
  deco: "DecoNetwork-style view",
};

/** Anything that is not a known view reads as the default, so a stray value can never break a page. */
export function parseBackOfficeView(value: unknown): BackOfficeView {
  return BACK_OFFICE_VIEWS.find((view) => view === value) ?? DEFAULT_BACK_OFFICE_VIEW;
}

/** The other view: what the switch offers. */
export const otherView = (view: BackOfficeView): BackOfficeView => (view === "deco" ? "standard" : "deco");
