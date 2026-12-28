"use server";

import { redirect } from "next/navigation";

import { cleanGroupName, cleanMessage, threadId } from "@/domain/team-messages";
import { requireStaff } from "@/server/auth";
import { addMessage, markThreadRead, mayOpenThread, startThread } from "@/server/team-messages";
import { listTaggable, personKey } from "@/server/team-notes";

/** Sends a message in a conversation this person can open. */
export async function sendMessageAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const me = personKey(user);
  const thread = threadId((formData.get("thread") ?? "").toString());
  if (thread === null || !(await mayOpenThread(me, thread))) redirect("/admin/messages");
  const body = cleanMessage((formData.get("body") ?? "").toString());
  if (body === "") redirect(`/admin/messages?thread=${thread}&notice=empty`);
  await addMessage({ thread, author: me, authorName: user.name, body });
  await markThreadRead(thread, me);
  redirect(`/admin/messages?thread=${thread}`);
}

export interface StartState {
  error: string | null;
}

/** Starts a one-on-one (one person picked) or a group (more), with its first message. */
export async function startThreadAction(_previous: StartState, formData: FormData): Promise<StartState> {
  const user = await requireStaff();
  const me = personKey(user);
  const allowed = new Set((await listTaggable()).map((person) => person.key));
  const people = formData
    .getAll("person")
    .map((value) => value.toString())
    .filter((key) => key !== me && allowed.has(key));
  if (people.length === 0) return { error: "Pick who to message." };
  const body = cleanMessage((formData.get("body") ?? "").toString());
  if (body === "") return { error: "Write the first message." };
  const name = people.length > 1 ? cleanGroupName((formData.get("name") ?? "").toString()) : null;
  const thread = await startThread({ author: me, authorName: user.name, people, name, body });
  redirect(`/admin/messages?thread=${thread}`);
}
