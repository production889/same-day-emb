import type { Metadata } from "next";

import { TODO_DAYS, addDays, todoCompletion } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { requireEosTool } from "@/server/auth";
import { leadershipPeople, listTodos, listTodosDue } from "@/server/eos-db";

import { EosFrame, Empty, cardClass } from "../eos-ui";
import { AddTodoForm, TodoRow } from "../todo-ui";

export const metadata: Metadata = { title: "To-dos" };
export const dynamic = "force-dynamic";

/** Seven-day action items from the Level 10. Done ones stay visible for a week. */
export default async function TodosPage() {
  await requireEosTool("todos");
  const today = businessToday();
  const [people, todos, dueLastWeek] = await Promise.all([leadershipPeople(), listTodos(addDays(today, -TODO_DAYS)), listTodosDue(addDays(today, -TODO_DAYS), today)]);
  const open = todos.filter((todo) => todo.doneOn === null);
  const finished = todos.filter((todo) => todo.doneOn !== null);
  const rate = todoCompletion(dueLastWeek, today);

  return (
    <EosFrame
      tab="todos"
      title="To-dos"
      intro={`Things to get done in the next 7 days, each with one owner. ${rate.percent === null ? "" : `${rate.done} of ${rate.total} due in the last 7 days were done on time (${rate.percent}%). EOS aims for 90%.`}`}
    >
      <section className={`${cardClass} p-5`}>
        <AddTodoForm people={people} today={today} />
      </section>
      <section className={cardClass}>
        <h2 className="px-4 pt-4 font-semibold">Open ({open.length})</h2>
        {open.length === 0 ? (
          <Empty>Nothing open.</Empty>
        ) : (
          <ul className="mt-2">
            {open.map((todo) => (
              <TodoRow key={todo.id} todo={todo} people={people} today={today} />
            ))}
          </ul>
        )}
      </section>
      {finished.length > 0 ? (
        <section className={cardClass}>
          <h2 className="px-4 pt-4 font-semibold">Done in the last 7 days ({finished.length})</h2>
          <ul className="mt-2">
            {finished.map((todo) => (
              <TodoRow key={todo.id} todo={todo} people={people} today={today} />
            ))}
          </ul>
        </section>
      ) : null}
    </EosFrame>
  );
}
