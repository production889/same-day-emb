"use client";

import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { isDefaultOrder, moveSection } from "@/domain/nav-order";

import { resetNavOrderAction, saveNavOrderAction } from "./actions";

interface Entry {
  section: string;
  label: string;
}

type Direction = "up" | "down";

const moveButton =
  "inline-flex h-10 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-sm font-medium hover:bg-raised/60 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40";

/**
 * The person's menu as a numbered list, each item with Move up and Move down buttons. Plain buttons, so Tab,
 * Enter and Space work as everywhere else. After a move, focus stays on the same button of the item that moved
 * (or its other button at either end), and a status line says where the item is now.
 */
export function ArrangeMenu({ items, defaults }: { items: Entry[]; defaults: Entry[] }) {
  const labels = new Map(defaults.map((entry) => [entry.section, entry.label]));
  const defaultOrder = defaults.map((entry) => entry.section);
  const [order, setOrder] = useState(() => items.map((entry) => entry.section));
  const [saved, setSaved] = useState(order);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [saving, startSaving] = useTransition();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const focusNext = useRef<{ section: string; direction: Direction } | null>(null);
  const isDefault = isDefaultOrder(order, defaultOrder);

  // After the list is redrawn in its new order, put focus back on the item that moved.
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    const other: Direction = target.direction === "up" ? "down" : "up";
    const same = buttons.current.get(`${target.section}:${target.direction}`);
    const fallback = buttons.current.get(`${target.section}:${other}`);
    (same && !same.disabled ? same : fallback)?.focus();
  }, [order]);

  function save(next: string[], message: string) {
    const previous = saved;
    setOrder(next);
    setFailed(false);
    setStatus(message);
    startSaving(async () => {
      const result = await saveNavOrderAction(next).catch(() => ({ ok: false }));
      if (result.ok) {
        setSaved(next);
      } else {
        setOrder(previous);
        setFailed(true);
        setStatus("Your menu order could not be saved. It is back to how it was. Please try again.");
      }
    });
  }

  function move(section: string, direction: Direction) {
    const next = moveSection(order, section, direction === "up" ? -1 : 1);
    if (next.every((value, index) => value === order[index])) return;
    const position = next.indexOf(section) + 1;
    focusNext.current = { section, direction };
    save(next, `${labels.get(section) ?? section} moved to position ${position} of ${next.length}.`);
  }

  function reset() {
    const previous = saved;
    setOrder(defaultOrder);
    setFailed(false);
    setStatus("Menu is back in the default order.");
    startSaving(async () => {
      const result = await resetNavOrderAction().catch(() => ({ ok: false }));
      if (result.ok) {
        setSaved(defaultOrder);
      } else {
        setOrder(previous);
        setFailed(true);
        setStatus("The default order could not be restored. Your order is unchanged. Please try again.");
      }
    });
  }

  const ref = (key: string) => (element: HTMLButtonElement | null) => {
    if (element) buttons.current.set(key, element);
    else buttons.current.delete(key);
  };

  return (
    <div className="mt-8">
      <h2 id="menu-order-heading" className="text-sm font-semibold text-slate">
        Your menu, top to bottom{isDefault ? " (default order)" : ""}
      </h2>
      <ol aria-labelledby="menu-order-heading" className="mt-3 flex flex-col gap-2" aria-busy={saving || undefined}>
        {order.map((section, index) => {
          const label = labels.get(section) ?? section;
          return (
            <li key={section} className="flex items-center gap-3 rounded-xl border border-line bg-charcoal px-4 py-2">
              <span className="w-6 text-right text-sm text-slate tabular-nums">{index + 1}.</span>
              <span className="flex-1 font-medium">{label}</span>
              <button
                ref={ref(`${section}:up`)}
                type="button"
                className={moveButton}
                disabled={index === 0}
                aria-label={`Move ${label} up`}
                onClick={() => move(section, "up")}
              >
                <ArrowUp aria-hidden="true" className="size-4" />
                <span aria-hidden="true">Up</span>
              </button>
              <button
                ref={ref(`${section}:down`)}
                type="button"
                className={moveButton}
                disabled={index === order.length - 1}
                aria-label={`Move ${label} down`}
                onClick={() => move(section, "down")}
              >
                <ArrowDown aria-hidden="true" className="size-4" />
                <span aria-hidden="true">Down</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {/* Never disabled: a button that disables itself under the keyboard would drop focus to the page. */}
        <Button type="button" variant="outline" size="md" onClick={reset}>
          <RotateCcw aria-hidden="true" />
          Reset to default order
        </Button>
        <p role="status" className={`text-sm ${failed ? "font-semibold text-notice" : "text-slate"}`}>
          {status}
        </p>
      </div>
      <p className="mt-4 text-sm text-slate">Changes save as you go. The menu shows your order on every page and every device you sign in on.</p>
    </div>
  );
}
