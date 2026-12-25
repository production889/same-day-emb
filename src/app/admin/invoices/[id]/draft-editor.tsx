"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/button";
import { canFinalize, formatCents, problems, totals, type InvoiceDraft, type Problem } from "@/domain/invoice";

import { SECTIONS, fieldId, isChanged, problemPlace, readDraft, savedRows, type Mistake, type Section } from "../draft-form";
import { TotalsList } from "./totals-list";

/**
 * Keeps the checklist, section links and preview of a draft in step with what is typed. It only reads the
 * form: saving, reviewing and finalizing are plain forms that work without it, and the server checks
 * everything again. Finalizing always uses the saved draft, so it is locked while there are unsaved changes.
 */

const FORM_ID = "draft-form";

interface Todo extends Omit<Problem, "field"> {
  /** The same problem keeps its key while its words change with what is typed. */
  key: string;
  section: Section | null;
  field: string | null;
}

interface Live {
  draft: InvoiceDraft;
  changed: boolean;
  mistakes: Mistake[];
  todos: Todo[];
}

interface Editor extends Live {
  savedTodos: Todo[];
  formKey: number;
  refresh: () => void;
  /** True once the form is sent: its fields start fresh from the saved draft when that arrives. */
  setSending: (sending: boolean) => void;
  stripeOn: boolean;
}

const EditorContext = createContext<Editor | null>(null);

function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (editor === null) throw new Error("This is only used inside DraftEditor.");
  return editor;
}

function toTodos(draft: InvoiceDraft, rows: Array<number | string>): Todo[] {
  return problems(draft).map((problem) => {
    const place = problemPlace(problem, rows, draft.source === "quote");
    return { ...problem, ...place, key: `${problem.field}:${place.field}` };
  });
}

/** Scrolls to a field and puts the cursor in it. */
function goTo(id: string): boolean {
  const target = document.getElementById(id);
  if (target === null) return false;
  target.scrollIntoView({ block: "center" });
  const control = target.matches("input, select, textarea, button") ? target : target.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea");
  control?.focus({ preventScroll: true });
  return true;
}

export function DraftEditor({
  saved,
  fields,
  customers,
  stripeOn,
  children,
}: {
  saved: InvoiceDraft;
  /** What the saved draft fills the form with. */
  fields: Record<string, string>;
  customers: Record<string, { name: string | null; email: string | null }>;
  stripeOn: boolean;
  children: React.ReactNode;
}) {
  const baseline = JSON.stringify([fields, saved]);
  const savedTodos = useMemo(() => toTodos(saved, savedRows(saved.items)), [saved]);
  const [typed, setTyped] = useState<Live | null>(null);
  const [seen, setSeen] = useState(baseline);
  const [sending, setSending] = useState(false);
  const [formKey, setFormKey] = useState(0);

  if (seen !== baseline) {
    // The draft was saved, so show it as saved. Without a save (a file was added, say), what is typed stays.
    setSeen(baseline);
    if (sending) {
      setSending(false);
      setTyped(null);
      setFormKey(formKey + 1);
    }
  }

  const refresh = useCallback(() => {
    const form = document.getElementById(FORM_ID);
    if (!(form instanceof HTMLFormElement)) return;
    const formData = new FormData(form);
    const { draft, rows, mistakes } = readDraft(formData, saved, fields.customerId ?? "", customers);
    setTyped({ draft, mistakes, changed: isChanged(formData, fields, saved), todos: toTodos(draft, rows) });
  }, [saved, fields, customers]);

  // Also catches fields the browser filled back in after a reload.
  useEffect(() => {
    const timer = setTimeout(refresh);
    return () => clearTimeout(timer);
  }, [refresh, formKey]);

  const changed = typed?.changed ?? false;
  useEffect(() => {
    if (!changed || sending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed, sending]);

  const live = typed ?? { draft: saved, changed: false, mistakes: [], todos: savedTodos };
  return <EditorContext value={{ ...live, savedTodos, formKey, refresh, setSending, stripeOn }}>{children}</EditorContext>;
}

/** Tells the editor when something changed that no typing shows, such as a line added by a button. */
export function useRefreshOn(value: unknown) {
  const { refresh } = useEditor();
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  }, [refresh]);
  useEffect(() => {
    latest.current();
  }, [value]);
}

export function DraftForm({ action, children }: { action: (formData: FormData) => Promise<void>; children: React.ReactNode }) {
  const { formKey, refresh, mistakes, setSending } = useEditor();
  return (
    <form
      key={formKey}
      id={FORM_ID}
      action={action}
      onInput={() => {
        setSending(false);
        refresh();
      }}
      onReset={() => setTimeout(refresh)}
      onSubmit={(event) => {
        // The server refuses these and the page would come back without what was typed, so stop here.
        if (mistakes[0]) {
          event.preventDefault();
          goTo(fieldId(mistakes[0].field));
          return;
        }
        setSending(true);
      }}
      className="flex flex-col gap-6"
    >
      {children}
    </form>
  );
}

/** What is wrong with a field right now: something that can't be saved, or something still to confirm. */
export function useFieldNote(name: string): string | null {
  const { mistakes, todos } = useEditor();
  const mistake = mistakes.find((entry) => entry.field === name);
  if (mistake) return mistake.text;
  const todo = todos.find((entry) => entry.blocking && entry.field === name);
  if (!todo) return null;
  if (todo.field?.startsWith("price")) return "Not set yet.";
  if (todo.field?.startsWith("style")) return "The email did not say which one.";
  if (todo.field?.startsWith("qty")) return "Enter a quantity.";
  return todo.text;
}

/** A labelled field that turns yellow, with a reason, while it needs something. */
export function Field({ name, label, className = "", children }: { name: string; label: string; className?: string; children: React.ReactNode }) {
  const note = useFieldNote(name);
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 text-sm text-slate ${note ? "[&_input]:border-notice [&_select]:border-notice" : ""} ${className}`}>
      <label htmlFor={fieldId(name)}>{label}</label>
      {children}
      {note ? <p className="text-notice">{note}</p> : null}
    </div>
  );
}

/** The reason alone, for a group of fields with its own heading. */
export function FieldNote({ name }: { name: string }) {
  const note = useFieldNote(name);
  return note ? <p className="text-sm text-notice">{note}</p> : null;
}

const jump = (id: string) => (event: React.MouseEvent) => {
  if (goTo(id)) event.preventDefault();
};

/** Links to the parts of the form, each with how many things are missing there. */
export function SectionNav() {
  const { todos, draft, changed } = useEditor();
  const total = totals(draft).totalCents;
  return (
    <div className="sticky top-[3.625rem] z-30 -mx-5 mt-6 border-b border-line bg-ink/95 px-5 backdrop-blur md:-mx-8 md:px-8 lg:top-0">
      <nav aria-label="Sections of this invoice" className="relative overflow-x-auto">
        <ul className="flex min-w-max gap-1">
          {(Object.keys(SECTIONS) as Section[]).map((section) => {
            const missing = todos.filter((todo) => todo.blocking && todo.section === section).length;
            return (
              <li key={section}>
                <a href={`#${section}`} className="flex min-h-11 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap text-slate hover:text-foreground">
                  {SECTIONS[section]}
                  {missing > 0 ? (
                    <span className="rounded-full bg-notice/15 px-2 py-0.5 text-sm font-semibold text-notice">
                      {missing}
                      <span className="sr-only"> to confirm</span>
                    </span>
                  ) : null}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      {/* Narrower screens have the preview below the form, so the total stays up here. */}
      <p className="flex justify-between gap-4 border-t border-line py-2 text-sm xl:hidden">
        <span>
          <span className="text-slate">Total </span>
          <span className="font-semibold tabular-nums">{total === null ? "A price is missing" : formatCents(total)}</span>
        </span>
        <SavedState changed={changed} />
      </p>
    </div>
  );
}

const SavedState = ({ changed }: { changed: boolean }) => <span className={`font-medium ${changed ? "text-notice" : "text-slate"}`}>{changed ? "Not saved yet" : "Saved"}</span>;

/** Everything to confirm, each linked to its field. Something just fixed stays, ticked, until the draft is saved. */
export function Checklist() {
  const { todos, savedTodos, mistakes } = useEditor();
  const blocking = todos.filter((todo) => todo.blocking);
  const notes = todos.filter((todo) => !todo.blocking);
  const done = savedTodos.filter((todo) => todo.blocking && !todos.some((entry) => entry.key === todo.key));
  const count = blocking.length;
  return (
    <>
      <h2 id="checklist-heading" className="text-lg font-semibold" aria-live="polite">
        {count === 0 ? "Everything is confirmed" : `${count} thing${count === 1 ? "" : "s"} to confirm`}
      </h2>
      {mistakes.length > 0 ? (
        <ul role="alert" className="mt-3 flex flex-col gap-2 text-sm font-medium text-danger">
          {mistakes.map((mistake) => (
            <li key={mistake.field}>
              <a href={`#${fieldId(mistake.field)}`} onClick={jump(fieldId(mistake.field))} className="underline underline-offset-4">
                {mistake.text}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {count + done.length > 0 ? (
        <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
          {blocking.map((todo) => (
            <ChecklistLink key={todo.text} todo={todo} />
          ))}
          {done.map((todo) => (
            <li key={todo.key} className="flex items-start gap-3 py-3 text-slate">
              <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-lime text-ink">
                <Check aria-hidden="true" className="size-3.5" />
              </span>
              <span>
                <span className="sr-only">Done: </span>
                {todo.text}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {notes.length > 0 ? (
        <>
          <h3 className="mt-4 text-sm font-semibold">Worth a look</h3>
          <ul className="mt-2 flex flex-col gap-2 text-sm text-slate">
            {notes.map((todo) => (
              <li key={todo.text}>
                <TodoAnchor todo={todo} className="underline-offset-4 hover:text-foreground hover:underline" />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

function TodoAnchor({ todo, className, children }: { todo: Todo; className: string; children?: React.ReactNode }) {
  const id = todo.field ? fieldId(todo.field) : (todo.section ?? "items");
  return (
    <a href={`#${id}`} onClick={jump(id)} className={className}>
      {children}
      {todo.text}
    </a>
  );
}

const ChecklistLink = ({ todo }: { todo: Todo }) => (
  <li>
    <TodoAnchor todo={todo} className="flex items-start gap-3 py-3 text-notice underline-offset-4 hover:underline">
      <span aria-hidden="true" className="mt-px size-5 shrink-0 rounded-full border-2 border-notice" />
    </TodoAnchor>
  </li>
);

/** The totals as typed, and whether they are saved. */
export function LivePreview() {
  const { draft, changed } = useEditor();
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <h2 id="preview-heading" className="text-lg font-semibold">
          Preview
        </h2>
        <span aria-live="polite" className="text-sm">
          <SavedState changed={changed} />
        </span>
      </div>
      <TotalsList draft={draft} />
    </>
  );
}

/** True when the only thing left is ticking that the draft was checked against the message. */
const onlyReviewLeft = (editor: Editor) => !editor.changed && editor.todos.filter((todo) => todo.blocking).every((todo) => todo.field === "review");

/** Save is the main button until there is nothing left to save. */
export function SaveButton() {
  const editor = useEditor();
  return (
    <Button type="submit" form={FORM_ID} size="md" variant={onlyReviewLeft(editor) ? "outline" : "default"}>
      Save draft
    </Button>
  );
}

export function ReviewButton() {
  const editor = useEditor();
  return (
    <>
      <Button type="submit" size="md" variant={onlyReviewLeft(editor) ? "default" : "outline"} disabled={editor.changed} className="mt-3">
        Mark reviewed
      </Button>
      {editor.changed ? <p className="mt-2 text-sm text-slate">Save first, so what you typed is kept.</p> : null}
    </>
  );
}

/** Finalizing uses the saved draft, so it waits until everything is confirmed and saved. */
export function FinalizeButton({ children }: { children: React.ReactNode }) {
  const { draft, changed, stripeOn, todos } = useEditor();
  const left = todos.filter((todo) => todo.blocking).length;
  const ready = canFinalize(draft) && !changed && stripeOn;
  return (
    <>
      <Button type="submit" size="md" variant={ready ? "default" : "outline"} disabled={!ready}>
        Finalize and get payment link
      </Button>
      <p className="mt-2 text-sm text-slate">
        {!stripeOn ? (
          "Billing is not switched on for this site yet, so invoices can be drafted but not finalized."
        ) : left > 0 ? (
          `Locked until ${left === 1 ? "the last thing is" : `all ${left} things below are`} confirmed and saved.`
        ) : changed ? (
          "Save first. Finalizing always uses the saved draft."
        ) : (
          children
        )}
      </p>
    </>
  );
}
