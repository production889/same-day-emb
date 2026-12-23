"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { safeBackLink, withParam } from "@/domain/back-link";
import { DIGITIZE_TRIGGERS, isDepartment } from "@/domain/production";
import { requireAdmin, requireOwner } from "@/server/auth";
import { JOB_MARKS, confirmJob, saveProductionSettings, setJobMark } from "@/server/production-db";

const jobId = z.uuid();
const personId = z.union([z.literal(""), z.uuid()]);

/** Staff confirm (or change) a job's department and person with one click. */
export async function confirmJobAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const back = safeBackLink(formData.get("back"), "/admin/today");
  const id = jobId.safeParse(formData.get("jobId"));
  const department = formData.get("department");
  const person = personId.safeParse(formData.get("assigneeId") ?? "");
  if (!id.success || !isDepartment(department) || !person.success) redirect(withParam(back, "job", "invalid"));
  const saved = await confirmJob(id.data, department, person.data === "" ? null : person.data);
  redirect(withParam(back, "job", saved ? "confirmed" : "invalid"));
}

/** The office marks a check done by hand (garments ordered or in, proof approved), or takes it back. */
export async function jobMarkAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const back = safeBackLink(formData.get("back"), "/admin/today");
  const id = jobId.safeParse(formData.get("jobId"));
  const mark = JOB_MARKS.find((option) => option === formData.get("mark"));
  if (!id.success || mark === undefined) redirect(withParam(back, "job", "invalid"));
  const on = formData.get("on") === "yes";
  const saved = await setJobMark(id.data, mark, on);
  redirect(withParam(back, "job", saved ? "marked" : "invalid"));
}

/** The owner's production settings: default people, when logos go to digitizing, whether embroidery needs a proof. */
export async function saveProductionSettingsAction(formData: FormData): Promise<void> {
  await requireOwner();
  const embroidery = personId.safeParse(formData.get("embroideryPersonId") ?? "");
  const dtf = personId.safeParse(formData.get("dtfPersonId") ?? "");
  const digitizeAt = DIGITIZE_TRIGGERS.find((trigger) => trigger === formData.get("digitizeAt"));
  const proof = formData.get("embroideryProofRequired");
  if (!embroidery.success || !dtf.success || digitizeAt === undefined || (proof !== "yes" && proof !== "no")) redirect("/admin/today/settings?saved=invalid");
  await saveProductionSettings({
    embroideryPersonId: embroidery.data === "" ? null : embroidery.data,
    dtfPersonId: dtf.data === "" ? null : dtf.data,
    digitizeAt,
    embroideryProofRequired: proof === "yes",
  });
  redirect("/admin/today/settings?saved=yes");
}
