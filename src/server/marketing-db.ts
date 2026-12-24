import "server-only";

import { randomUUID } from "node:crypto";

import { onlyNew, type VideoDetails, type VideoStatus } from "@/domain/marketing";
import { businessToday } from "@/domain/pricing";

import { requireMarketing } from "./auth";
import { pool } from "./db";

/** Marketing videos. Every exported function checks who is asking itself. */

export interface Video extends VideoDetails {
  id: string;
  updatedAt: string;
  updatedBy: string;
}

interface VideoRow {
  id: string;
  title: string;
  link: string | null;
  status: VideoStatus;
  month: string | null;
  posted_on: string | null;
  styles: string[];
  people: string[];
  platforms: string[];
  caption: string | null;
  on_screen: string | null;
  updated_at: Date;
  updated_by: string;
}

const SELECT = "SELECT id::text, title, link, status, to_char(month, 'YYYY-MM') AS month, posted_on::text, styles, people, platforms, caption, on_screen, updated_at, updated_by FROM marketing_videos";

const fromRow = (row: VideoRow): Video => ({
  id: row.id,
  title: row.title,
  link: row.link,
  status: row.status,
  month: row.month,
  postedOn: row.posted_on,
  styles: row.styles,
  people: row.people,
  platforms: row.platforms,
  caption: row.caption,
  onScreen: row.on_screen,
  updatedAt: row.updated_at.toISOString(),
  updatedBy: row.updated_by,
});

/** Every video, in the order they were added. */
export async function listVideos(): Promise<Video[]> {
  await requireMarketing();
  return (await (await pool()).query<VideoRow>(`${SELECT} ORDER BY created_at, id`)).rows.map(fromRow);
}

export async function getVideo(id: string): Promise<Video | null> {
  await requireMarketing();
  const row = (await (await pool()).query<VideoRow>(`${SELECT} WHERE id = $1`, [id])).rows[0];
  return row ? fromRow(row) : null;
}

const values = (video: VideoDetails, by: string) => [
  video.title,
  video.link,
  video.status,
  video.month === null ? null : `${video.month}-01`,
  video.status === "posted" ? video.postedOn : null,
  video.styles,
  video.people,
  video.platforms,
  video.caption,
  video.onScreen,
  by,
];

export async function addVideo(video: VideoDetails): Promise<string> {
  const user = await requireMarketing();
  const id = randomUUID();
  await (await pool()).query(
    `INSERT INTO marketing_videos (id, title, link, status, month, posted_on, styles, people, platforms, caption, on_screen, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, ...values(video, user.name)],
  );
  return id;
}

/** False when the video has been deleted. */
export async function saveVideo(id: string, video: VideoDetails): Promise<boolean> {
  const user = await requireMarketing();
  const saved = await (await pool()).query(
    `UPDATE marketing_videos SET title = $2, link = $3, status = $4, month = $5, posted_on = $6, styles = $7, people = $8, platforms = $9,
       caption = $10, on_screen = $11, updated_by = $12, updated_at = now() WHERE id = $1`,
    [id, ...values(video, user.name)],
  );
  return saved.rowCount === 1;
}

/** Changes only the stage. A video that becomes posted gets today's date, unless it already has one. */
export async function moveVideo(id: string, status: VideoStatus): Promise<void> {
  const user = await requireMarketing();
  await (await pool()).query(
    `UPDATE marketing_videos SET status = $2, posted_on = CASE WHEN $2 = 'posted' THEN coalesce(posted_on, $3::date) END, updated_by = $4, updated_at = now()
      WHERE id = $1 AND status <> $2`,
    [id, status, businessToday(), user.name],
  );
}

export async function deleteVideo(id: string): Promise<void> {
  await requireMarketing();
  await (await pool()).query("DELETE FROM marketing_videos WHERE id = $1", [id]);
}

/** Adds the videos that aren't there yet and leaves the rest as they are. Returns how many were added. */
export async function importVideos(videos: VideoDetails[]): Promise<number> {
  const user = await requireMarketing();
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    // Two imports at once would each miss what the other is adding.
    await client.query("LOCK TABLE marketing_videos IN SHARE ROW EXCLUSIVE MODE");
    const known = (await client.query<{ title: string; link: string | null }>("SELECT title, link FROM marketing_videos")).rows;
    const added = onlyNew(videos, known);
    for (const [index, video] of added.entries()) {
      // A millisecond apart, so they keep the sheet's order.
      await client.query(
        `INSERT INTO marketing_videos (id, title, link, status, month, posted_on, styles, people, platforms, caption, on_screen, updated_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now() + make_interval(secs => $13))`,
        [randomUUID(), ...values(video, user.name), index / 1000],
      );
    }
    await client.query("COMMIT");
    return added.length;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
