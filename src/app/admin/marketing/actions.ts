"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { MAX_CAPTION, MAX_TITLE, VIDEO_STATUSES, isMonth, readPlanner, sameName, splitList, webLink, type VideoDetails } from "@/domain/marketing";
import { requireMarketing } from "@/server/auth";
import { addVideo, assignableNames, deleteVideo, importVideos, moveVideo, saveVideo } from "@/server/marketing-db";

const BOARD = "/admin/marketing";
const MAX_SHEET_BYTES = 2 * 1024 * 1024;

const text = (formData: FormData, name: string) => (formData.get(name) ?? "").toString().trim();
const paragraph = (formData: FormData, name: string) => text(formData, name).replace(/\r\n/g, "\n").slice(0, MAX_CAPTION) || null;

/** The video a form belongs to. A form without one goes back to the board. */
function videoId(formData: FormData): string {
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect(BOARD);
  return id.data;
}

export interface VideoFormState {
  error: string | null;
}

async function readForm(formData: FormData): Promise<VideoDetails | { error: string }> {
  const title = text(formData, "title").replace(/\s+/g, " ").slice(0, MAX_TITLE);
  if (title === "") return { error: "Give the video a name." };
  const status = z.enum(VIDEO_STATUSES).safeParse(formData.get("status"));
  if (!status.success) return { error: "Pick a status." };
  const typedLink = text(formData, "link");
  const link = webLink(typedLink);
  if (typedLink !== "" && link === null) return { error: "The link needs to be a full web address, starting with https://." };
  const month = text(formData, "month");
  if (month !== "" && !isMonth(month)) return { error: "Pick the month as year and month, like 2027-01." };
  const typedDate = text(formData, "postedOn");
  const postedOn = z.iso.date().safeParse(typedDate);
  if (typedDate !== "" && !postedOn.success) return { error: "That date posted doesn't look right." };
  if (typedDate !== "" && status.data !== "posted") return { error: "A date posted needs the status Posted. Change the status, or clear the date." };
  const typedDue = text(formData, "due");
  const due = z.iso.date().safeParse(typedDue);
  if (typedDue !== "" && !due.success) return { error: "That due date doesn't look right." };
  const several = (name: string) => splitList(formData.getAll(name).join(","));
  return {
    title,
    link,
    status: status.data,
    month: month || null,
    postedOn: postedOn.success ? postedOn.data : null,
    due: due.success ? due.data : null,
    assignedTo: sameName(text(formData, "assignedTo"), await assignableNames()),
    styles: several("styles"),
    people: several("people"),
    platforms: several("platforms"),
    caption: paragraph(formData, "caption"),
    onScreen: paragraph(formData, "onScreen"),
  };
}

/** Adds a video, or saves the one the form names. */
export async function saveVideoAction(_previous: VideoFormState, formData: FormData): Promise<VideoFormState> {
  await requireMarketing();
  const video = await readForm(formData);
  if ("error" in video) return video;
  if (formData.get("id") === null) {
    await addVideo(video);
  } else if (!(await saveVideo(videoId(formData), video))) {
    return { error: "This video was deleted by someone else." };
  }
  const month = video.postedOn?.slice(0, 7) ?? video.month ?? "older";
  redirect(`${BOARD}?month=${month}&notice=saved`);
}

/** The button on a card: straight to the stage it names, staying on the board. */
export async function moveVideoAction(formData: FormData): Promise<void> {
  await requireMarketing();
  const id = videoId(formData);
  const status = z.enum(VIDEO_STATUSES).safeParse(formData.get("status"));
  if (status.success) await moveVideo(id, status.data);
  revalidatePath(BOARD);
}

export async function deleteVideoAction(formData: FormData): Promise<void> {
  await requireMarketing();
  const id = videoId(formData);
  if (formData.get("confirm") !== "yes") redirect(`${BOARD}/${id}?error=confirm`);
  await deleteVideo(id);
  redirect(`${BOARD}?notice=deleted`);
}

export interface ImportState {
  error: string | null;
  result: { added: number; skipped: number; warnings: string[] } | null;
}

/** Brings in one Content Planner tab saved as CSV. Videos already here are left as they are. */
export async function importPlannerAction(_previous: ImportState, formData: FormData): Promise<ImportState> {
  await requireMarketing();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Pick the CSV file first.", result: null };
  if (file.size > MAX_SHEET_BYTES) return { error: "That file is over 2 MB, so it isn't one tab of the planner.", result: null };
  const plan = readPlanner(await file.text());
  if (plan === null) return { error: "That file doesn't have the planner's columns (video links, Status). Open the Content Planner tab in the sheet, then download it as CSV.", result: null };
  const added = await importVideos(plan.videos);
  revalidatePath(BOARD);
  return { error: null, result: { added, skipped: plan.videos.length - added, warnings: plan.warnings } };
}
