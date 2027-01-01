import { TODO_DAYS, addDays, isTodoLate, shortDate } from "@/domain/eos";
import type { Person, Todo } from "@/server/eos-db";

import { Pill } from "../production-ui";
import { addTodoAction, deleteTodoAction, saveTodoAction, todoDoneAction } from "./actions";
import { PersonSelect, fieldClass, labelClass, nameOf, primaryButton, smallButton } from "./eos-ui";

/** A to-do with its done box, shared by the To-dos page and the Level 10. */
export function TodoRow({ todo, people, today }: { todo: Todo; people: Person[]; today: string }) {
  const finished = todo.doneOn !== null;
  return (
    <li className="flex flex-col gap-2 border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-3">
        <form action={todoDoneAction}>
          <input type="hidden" name="id" value={todo.id} />
          <input type="hidden" name="done" value={finished ? "no" : "yes"} />
          <button
            type="submit"
            aria-label={finished ? `Mark "${todo.title}" not done` : `Mark "${todo.title}" done`}
            className={`flex size-7 items-center justify-center rounded-md border ${finished ? "border-lime bg-lime/20 text-lime" : "border-line-strong hover:bg-raised"}`}
          >
            {finished ? "✓" : ""}
          </button>
        </form>
        <span className={`min-w-0 flex-1 ${finished ? "text-slate line-through" : ""}`}>
          {todo.title}
          {todo.issueTitle ? <span className="block text-xs text-slate">From issue: {todo.issueTitle}</span> : null}
        </span>
        <span className="text-sm text-slate">{nameOf(people, todo.who)}</span>
        {isTodoLate(todo, today) ? <Pill tone="danger">Late, due {shortDate(todo.due)}</Pill> : <span className="text-sm text-slate tabular-nums">Due {shortDate(todo.due)}</span>}
      </div>
      {finished ? null : (
        <details className="pl-10">
          <summary className="cursor-pointer text-xs text-slate">Change or delete</summary>
          <form action={saveTodoAction} className="mt-2 grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
            <input type="hidden" name="id" value={todo.id} />
            <label className={labelClass}>
              To-do
              <input name="title" required maxLength={200} defaultValue={todo.title} className={fieldClass} />
            </label>
            <PersonSelect people={people} value={todo.who} />
            <label className={labelClass}>
              Due
              <input type="date" name="due" required defaultValue={todo.due} className={fieldClass} />
            </label>
            <button type="submit" className={primaryButton}>
              Save
            </button>
          </form>
          <form action={deleteTodoAction} className="mt-2">
            <input type="hidden" name="id" value={todo.id} />
            <button type="submit" className={`${smallButton} text-danger`}>
              Delete
            </button>
          </form>
        </details>
      )}
    </li>
  );
}

export function AddTodoForm({ people, today }: { people: Person[]; today: string }) {
  return (
    <form action={addTodoAction} className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
      <label className={labelClass}>
        New to-do
        <input name="title" required maxLength={200} placeholder="Call the thread supplier about the back order" className={fieldClass} />
      </label>
      <PersonSelect people={people} />
      <label className={labelClass}>
        Due
        <input type="date" name="due" required defaultValue={addDays(today, TODO_DAYS)} className={fieldClass} />
      </label>
      <button type="submit" className={primaryButton}>
        Add
      </button>
    </form>
  );
}
