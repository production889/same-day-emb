import { LayoutTemplate } from "lucide-react";

import { BACK_OFFICE_VIEW_LABELS, otherView, type BackOfficeView } from "@/domain/back-office-view";

import { setBackOfficeViewAction } from "./view-actions";

/**
 * The button that moves the signed-in person to the other back office look. A plain form, so it works without
 * JavaScript. The choice is theirs alone and is kept for their next visit, on any device.
 */
export function ViewSwitch({ current, className }: { current: BackOfficeView; className: string }) {
  const next = otherView(current);
  return (
    <form action={setBackOfficeViewAction}>
      <input type="hidden" name="view" value={next} />
      <button type="submit" className={className}>
        <LayoutTemplate aria-hidden="true" className="size-4 shrink-0" />
        <span>{`Switch to ${BACK_OFFICE_VIEW_LABELS[next]}`}</span>
      </button>
    </form>
  );
}
