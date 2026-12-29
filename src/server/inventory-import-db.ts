import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { PoolClient } from "pg";

import { importTotals, isReady, matchKey, readImportFile, type HoldReason, type ImportFileProblem, type ImportRow } from "@/domain/inventory-import";

import { requireAdmin } from "./auth";
import { pool } from "./db";
import { inTransaction, logChange } from "./inventory-db";

/**
 * CSV imports of count sheets. The office only, like the rest of Inventory. A file is read and checked,
 * and the result is stored as a preview; nothing goes on the shelves until someone saves that preview.
 * Saving takes only the ready rows, checks them again against the shelves, and writes them all in one
 * transaction: either every ready row is saved or none is. A preview can be saved once, the same file can
 * be saved once, and a source reference can be on one row only.
 */

export type ImportStatus = "previewed" | "saved" | "discarded" | "undone";

export interface StoredImportRow extends ImportRow {
  /** Rows already in Inventory that this row may repeat, with whether they were removed. */
  matches: Array<{ id: string; removed: boolean }>;
}

export interface InventoryImport {
  id: string;
  fileName: string | null;
  status: ImportStatus;
  rows: StoredImportRow[];
  createdBy: string;
  createdAt: string;
  savedBy: string | null;
  savedAt: string | null;
  undoneBy: string | null;
  undoneAt: string | null;
}

export interface ImportSummary {
  id: string;
  fileName: string | null;
  status: ImportStatus;
  readyRows: number;
  readyPieces: number;
  heldRows: number;
  createdBy: string;
  createdAt: string;
  savedAt: string | null;
}

interface ShelfRow {
  id: string;
  category: string;
  style: string | null;
  brand: string | null;
  color: string;
  size: string;
  location: string | null;
  notes: string | null;
  source_ref: string | null;
  removed: boolean;
}

const fileHash = (text: string): string => createHash("sha256").update(text.replace(/\r\n?/g, "\n").trim()).digest("hex");
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The reference as a whole word or phrase in a note, so "IMG_0001 row 1" doesn't match "IMG_0001 row 10". */
const mentions = (notes: string | null, ref: string): boolean => notes !== null && new RegExp(`(^|[^a-z0-9])${escapeRegExp(ref.toLowerCase())}([^a-z0-9]|$)`).test(notes.toLowerCase());

/** Holds rows that repeat what's in Inventory, on the shelves or removed, or a source already entered. */
function checkAgainstShelves(rows: ImportRow[], shelves: ShelfRow[]): StoredImportRow[] {
  const byKey = new Map<string, ShelfRow[]>();
  for (const shelf of shelves) {
    const key = matchKey(shelf);
    byKey.set(key, [...(byKey.get(key) ?? []), shelf]);
  }
  return rows.map((row) => {
    const holds: HoldReason[] = [...row.holds];
    const matched = row.fields ? (byKey.get(matchKey(row.fields)) ?? []) : [];
    if (matched.some((shelf) => !shelf.removed)) holds.push("matches-shelves");
    if (matched.some((shelf) => shelf.removed)) holds.push("matches-removed");
    const ref = row.sourceRef.toLowerCase();
    const entered = ref ? shelves.filter((shelf) => shelf.source_ref?.toLowerCase() === ref || mentions(shelf.notes, ref)) : [];
    if (entered.length > 0) holds.push("already-imported");
    const matches = [...matched, ...entered].filter((shelf, index, all) => all.findIndex((other) => other.id === shelf.id) === index);
    return { ...row, holds: [...new Set(holds)], matches: matches.map((shelf) => ({ id: shelf.id, removed: shelf.removed })) };
  });
}

async function shelfRows(client: PoolClient | Awaited<ReturnType<typeof pool>>): Promise<ShelfRow[]> {
  const result = await client.query<ShelfRow>(
    "SELECT id::text, category, style, brand, color, size, location, notes, source_ref, removed_at IS NOT NULL AS removed FROM inventory_items",
  );
  return result.rows;
}

/** Reads a file and stores what it would do. Returns the preview's id, or why the file can't be read. */
export async function previewImport(fileName: string | null, text: string): Promise<{ id: string } | { problem: ImportFileProblem }> {
  const user = await requireAdmin();
  const read = readImportFile(text);
  if ("problem" in read) return read;
  const database = await pool();
  const rows = checkAgainstShelves(read.rows, await shelfRows(database));
  const totals = importTotals(rows);
  const id = randomUUID();
  await database.query(
    `INSERT INTO inventory_imports (id, file_name, file_hash, rows, ready_rows, ready_pieces, held_rows, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, fileName?.slice(0, 200) ?? null, fileHash(text), JSON.stringify(rows), totals.ready, totals.readyPieces, totals.held, user.name],
  );
  return { id };
}

interface ImportRecord {
  id: string;
  file_name: string | null;
  file_hash: string;
  status: ImportStatus;
  rows: StoredImportRow[];
  ready_rows: number;
  ready_pieces: number;
  held_rows: number;
  created_by: string;
  created_at: Date;
  saved_by: string | null;
  saved_at: Date | null;
  undone_by: string | null;
  undone_at: Date | null;
}

export async function getImport(id: string): Promise<InventoryImport | null> {
  await requireAdmin();
  const found = await (await pool()).query<ImportRecord>("SELECT * FROM inventory_imports WHERE id = $1", [id]);
  const row = found.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id,
    fileName: row.file_name,
    status: row.status,
    rows: row.rows,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    savedBy: row.saved_by,
    savedAt: row.saved_at?.toISOString() ?? null,
    undoneBy: row.undone_by,
    undoneAt: row.undone_at?.toISOString() ?? null,
  };
}

export async function listImports(): Promise<ImportSummary[]> {
  await requireAdmin();
  const found = await (await pool()).query<ImportRecord>(
    "SELECT id::text, file_name, status, ready_rows, ready_pieces, held_rows, created_by, created_at, saved_at FROM inventory_imports ORDER BY created_at DESC LIMIT 20",
  );
  return found.rows.map((row) => ({
    id: row.id,
    fileName: row.file_name,
    status: row.status,
    readyRows: row.ready_rows,
    readyPieces: row.ready_pieces,
    heldRows: row.held_rows,
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
    savedAt: row.saved_at?.toISOString() ?? null,
  }));
}

export type SaveResult = "saved" | "missing" | "already-saved" | "closed" | "counts-differ" | "nothing-ready" | "same-file" | "changed";

/**
 * Saves a preview's ready rows, all or none. The person saving confirms the counts they saw, so a different
 * or changed preview can't be saved by mistake. Inventory is locked against other changes while the rows are
 * checked again and written; if anything now repeats a row on the shelves, nothing is saved.
 */
export async function saveImport(id: string, seen: { rows: number; pieces: number }): Promise<SaveResult> {
  const user = await requireAdmin();
  try {
    return await inTransaction(async (client) => {
      const found = await client.query<ImportRecord>("SELECT * FROM inventory_imports WHERE id = $1 FOR UPDATE", [id]);
      const record = found.rows[0];
      if (record === undefined) return "missing";
      if (record.status === "saved") return "already-saved";
      if (record.status !== "previewed") return "closed";
      const ready = record.rows.filter(isReady);
      if (ready.length === 0) return "nothing-ready";
      const pieces = ready.reduce((sum, row) => sum + (row.fields?.qty ?? 0), 0);
      if (ready.length !== record.ready_rows || seen.rows !== ready.length || seen.pieces !== pieces) return "counts-differ";
      const sameFile = await client.query("SELECT 1 FROM inventory_imports WHERE file_hash = $1 AND status = 'saved'", [record.file_hash]);
      if (sameFile.rowCount) return "same-file";
      await client.query("LOCK TABLE inventory_items IN SHARE ROW EXCLUSIVE MODE");
      const rechecked = checkAgainstShelves(ready, await shelfRows(client));
      if (rechecked.some((row) => !isReady(row))) return "changed";
      // Every check comes before the first write: a return below this line would commit the rows written so far.
      const toSave = ready.flatMap((row) => (row.fields === null ? [] : [{ row, fields: row.fields }]));
      if (toSave.length !== ready.length) return "changed";
      const note = `Imported from ${record.file_name ?? "a CSV file"}`;
      for (const { row, fields } of toSave) {
        const itemId = randomUUID();
        await client.query(
          `INSERT INTO inventory_items (id, category, style, brand, color, size, qty, condition, location, use_for, notes, flagged, counted_by, import_id, source_ref)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [itemId, fields.category, fields.style, fields.brand, fields.color, fields.size, fields.qty, fields.condition, fields.location, fields.useFor, fields.notes, fields.flagged, user.name, id, row.sourceRef],
        );
        await logChange(client, itemId, "added", null, fields.qty, user.name, note);
      }
      await client.query("UPDATE inventory_imports SET status = 'saved', saved_by = $2, saved_at = now() WHERE id = $1", [id, user.name]);
      return "saved";
    });
  } catch (error) {
    // Another import or entry got there first (a source or the same file saved at the same moment): nothing was saved.
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") return "changed";
    throw error;
  }
}

/** Throws a preview away without saving anything. */
export async function discardImport(id: string): Promise<boolean> {
  await requireAdmin();
  const result = await (await pool()).query("UPDATE inventory_imports SET status = 'discarded' WHERE id = $1 AND status = 'previewed'", [id]);
  return (result.rowCount ?? 0) > 0;
}

export type UndoResult = "undone" | "missing" | "not-saved" | "changed-since";

/**
 * Takes a saved import's rows off the shelves again, all at once, when it was a mistake. Only while none of
 * them has been recounted, used or edited since: then it would undo real work, so nothing is removed and the
 * rows have to be fixed one by one. Removed rows keep their history and can be put back.
 */
export async function undoImport(id: string): Promise<UndoResult> {
  const user = await requireAdmin();
  return inTransaction(async (client) => {
    const found = await client.query<{ status: ImportStatus }>("SELECT status FROM inventory_imports WHERE id = $1 FOR UPDATE", [id]);
    const record = found.rows[0];
    if (record === undefined) return "missing";
    if (record.status !== "saved") return "not-saved";
    const items = await client.query<{ id: string; qty: number }>("SELECT id::text, qty FROM inventory_items WHERE import_id = $1 FOR UPDATE", [id]);
    const touched = await client.query("SELECT 1 FROM inventory_changes WHERE item_id IN (SELECT id FROM inventory_items WHERE import_id = $1) AND kind <> 'added' LIMIT 1", [id]);
    if (touched.rowCount) return "changed-since";
    await client.query("UPDATE inventory_items SET removed_at = now(), updated_at = now() WHERE import_id = $1 AND removed_at IS NULL", [id]);
    for (const item of items.rows) await logChange(client, item.id, "removed", item.qty, item.qty, user.name, "Import undone");
    await client.query("UPDATE inventory_imports SET status = 'undone', undone_by = $2, undone_at = now() WHERE id = $1", [id, user.name]);
    return "undone";
  });
}
