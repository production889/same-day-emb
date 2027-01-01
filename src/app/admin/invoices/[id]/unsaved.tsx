"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * Knows when the draft form holds changes that aren't saved. Finalizing and marking reviewed always use the
 * saved draft, so their buttons wait for a save. Without JavaScript the buttons work as plain forms, and the
 * server checks everything again either way.
 */

const FORM_ID = "invoice-form";
const UnsavedContext = createContext(false);

const tidy = (value: string) => value.replace(/\s+/g, " ").trim();
const draftForm = () => document.getElementById(FORM_ID) as HTMLFormElement | null;

/** What the form would send now, or what the page first filled it with. */
function contents(form: HTMLFormElement, filled = false): string {
  const entries: string[][] = [];
  for (const field of form.elements) {
    if (field instanceof HTMLInputElement) {
      if (!field.name || field.name.startsWith("$")) continue;
      if (field.type === "checkbox") entries.push([field.name, String(filled ? field.defaultChecked : field.checked)]);
      else entries.push([field.name, tidy(filled ? field.defaultValue : field.value)]);
    } else if (field instanceof HTMLTextAreaElement) entries.push([field.name, tidy(filled ? field.defaultValue : field.value)]);
    else if (field instanceof HTMLSelectElement) {
      const first = [...field.options].find((option) => option.defaultSelected) ?? field.options[0];
      entries.push([field.name, filled ? (first?.value ?? "") : field.value]);
    }
  }
  return JSON.stringify(entries);
}

export function UnsavedChanges({ savedAt, children }: { savedAt: string; children: React.ReactNode }) {
  const [unsaved, setUnsaved] = useState(false);
  const saved = useRef<string | null>(null);
  const sent = useRef<string | null>(null);

  useEffect(() => {
    const form = draftForm();
    if (form === null) return;
    // After a save, what was sent is what is saved. Anything typed while it was sending still counts as unsaved.
    if (sent.current !== null) saved.current = sent.current;
    else saved.current ??= contents(form, true);
    sent.current = null;

    const compare = () => setUnsaved(contents(form) !== saved.current);
    // After React has put a click or a keystroke into the form.
    let timer = setTimeout(compare);
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(compare);
    };
    const typed = () => {
      // Editing again after a save that was refused: what was sent was never saved.
      sent.current = null;
      later();
    };
    const sending = () => {
      sent.current = contents(form);
    };
    form.addEventListener("input", typed);
    form.addEventListener("submit", sending, true);
    form.addEventListener("reset", later);
    // Buttons that add, remove or switch something send no input event. Some are in dialogs.
    document.addEventListener("click", later);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("input", typed);
      form.removeEventListener("submit", sending, true);
      form.removeEventListener("reset", later);
      document.removeEventListener("click", later);
    };
  }, [savedAt]);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (sent.current === null) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  return <UnsavedContext value={unsaved}>{children}</UnsavedContext>;
}

/** Said beside the preview, which shows the saved draft. */
export function SavedState() {
  const unsaved = useContext(UnsavedContext);
  return (
    <span aria-live="polite" className={`text-sm font-medium ${unsaved ? "text-notice" : "text-slate"}`}>
      {unsaved ? "Changes not saved yet" : "As saved"}
    </span>
  );
}

/** A button that uses the saved draft, so it waits while there are changes to save. */
export function AfterSaveButton({ disabled = false, variant = "default", className = "", children }: { disabled?: boolean; variant?: "default" | "outline"; className?: string; children: React.ReactNode }) {
  const unsaved = useContext(UnsavedContext);
  return (
    <>
      <Button type="submit" size="md" variant={variant} disabled={disabled || unsaved} className={className}>
        {children}
      </Button>
      {unsaved ? <p className="mt-2 text-sm font-medium text-notice">Save the draft first. This uses the saved draft.</p> : null}
    </>
  );
}

/** A link that also puts the cursor in the field it goes to. */
export function FieldLink({ target, className, children }: { target: string; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={`#${target}`}
      className={className}
      onClick={(event) => {
        const place = document.getElementById(target);
        if (place === null) return;
        event.preventDefault();
        const folded = place.closest("details");
        if (folded) folded.open = true;
        place.scrollIntoView({ block: place.matches("section") ? "start" : "center" });
        const control = place.matches("input, select, textarea") ? place : place.querySelector<HTMLElement>("button, input:not([type=hidden])");
        control?.focus({ preventScroll: true });
      }}
    >
      {children}
    </a>
  );
}
