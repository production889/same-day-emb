import "server-only";

import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

import type { StaffRole } from "@/domain/staff";

import { pool } from "./db";

/**
 * Staff accounts and their sessions. Passwords are stored as scrypt hashes; session and setup links are
 * random tokens stored only as SHA-256 hashes. Nothing here can be turned back into a password or a link.
 */

const SETUP_DAYS = 7;
export const STAFF_SESSION_DAYS = 7;
const SCRYPT = { N: 16_384, r: 8, p: 5, maxmem: 64 * 1024 * 1024 };

export interface StaffRow {
  id: string;
  name: string;
  username: string;
  /** Where a digitizer is told about new work. */
  email: string | null;
  role: StaffRole;
  active: boolean;
  /** Whether they have chosen a password yet. */
  ready: boolean;
  last_sign_in_at: string | null;
}

const COLUMNS = "id, name, username, email, role, active, password_hash IS NOT NULL AS ready, last_sign_in_at";
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const derive = (password: string, salt: Buffer, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFKC"), salt, 32, options, (error, key) => (error ? reject(error) : resolve(key))));

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt, SCRYPT)).toString("base64url")}`;
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [salt = "", key = ""] = stored.split(".");
  const expected = Buffer.from(key, "base64url");
  const given = await derive(password, Buffer.from(salt, "base64url"), SCRYPT);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function listStaff(): Promise<StaffRow[]> {
  return (await (await pool()).query<StaffRow>(`SELECT ${COLUMNS} FROM staff ORDER BY active DESC, lower(name)`)).rows;
}

/** Adds someone and returns the one-time token for choosing their password. Null when the username is taken. */
export async function addStaff(person: { name: string; username: string; role: StaffRole; email: string | null }): Promise<string | null> {
  const token = randomBytes(32).toString("base64url");
  const added = await (await pool()).query(
    `INSERT INTO staff (id, name, username, role, setup_token_hash, setup_expires_at, email)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7) ON CONFLICT (username) DO NOTHING`,
    [randomUUID(), person.name, person.username, person.role, digest(token), SETUP_DAYS, person.email],
  );
  return added.rowCount === 1 ? token : null;
}

/** A new link to choose a password, replacing any earlier link. The current password works until it is used. */
export async function newSetupToken(id: string): Promise<{ token: string; name: string; email: string | null } | null> {
  const token = randomBytes(32).toString("base64url");
  const result = await (await pool()).query<{ name: string; email: string | null }>(
    "UPDATE staff SET setup_token_hash = $2, setup_expires_at = now() + make_interval(days => $3) WHERE id = $1 AND active RETURNING name, email",
    [id, digest(token), SETUP_DAYS],
  );
  return result.rows[0] ? { token, ...result.rows[0] } : null;
}

export async function staffForSetupToken(token: string): Promise<{ name: string; username: string } | null> {
  const result = await (await pool()).query<{ name: string; username: string }>(
    "SELECT name, username FROM staff WHERE setup_token_hash = $1 AND setup_expires_at > now() AND active",
    [digest(token)],
  );
  return result.rows[0] ?? null;
}

/** Saves the password chosen from a setup link. The link stops working, and anyone signed in as them is signed out. */
export async function choosePassword(token: string, password: string): Promise<{ id: string; role: StaffRole } | null> {
  const hash = await hashPassword(password);
  const database = await pool();
  const result = await database.query<{ id: string; role: StaffRole }>(
    `UPDATE staff SET password_hash = $2, setup_token_hash = NULL, setup_expires_at = NULL
      WHERE setup_token_hash = $1 AND setup_expires_at > now() AND active RETURNING id, role`,
    [digest(token), hash],
  );
  const person = result.rows[0];
  if (!person) return null;
  await database.query("DELETE FROM staff_sessions WHERE staff_id = $1", [person.id]);
  return person;
}

export async function setStaffRole(id: string, role: StaffRole): Promise<void> {
  await (await pool()).query("UPDATE staff SET role = $2 WHERE id = $1", [id, role]);
}

export async function setStaffEmail(id: string, email: string | null): Promise<void> {
  await (await pool()).query("UPDATE staff SET email = $2 WHERE id = $1", [id, email]);
}

/** Turning someone off signs them out everywhere at once and cancels any unused link. */
export async function setStaffActive(id: string, active: boolean): Promise<void> {
  const database = await pool();
  await database.query("UPDATE staff SET active = $2, setup_token_hash = NULL, setup_expires_at = NULL WHERE id = $1", [id, active]);
  if (!active) await database.query("DELETE FROM staff_sessions WHERE staff_id = $1", [id]);
}

let decoy: Promise<string> | null = null;

/** The person with this username and password, or null. Takes as long for an unknown username as for a wrong password. */
export async function checkStaffPassword(username: string, password: string): Promise<{ id: string; role: StaffRole } | null> {
  const result = await (await pool()).query<{ id: string; role: StaffRole; password_hash: string | null }>(
    "SELECT id, role, password_hash FROM staff WHERE username = $1 AND active",
    [username],
  );
  const person = result.rows[0];
  decoy ??= hashPassword(randomBytes(16).toString("hex"));
  const correct = await matches(password, person?.password_hash ?? (await decoy));
  return person?.password_hash && correct ? { id: person.id, role: person.role } : null;
}

export async function startStaffSession(staffId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const database = await pool();
  await database.query("DELETE FROM staff_sessions WHERE expires_at < now()");
  await database.query("INSERT INTO staff_sessions (token_hash, staff_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))", [digest(token), staffId, STAFF_SESSION_DAYS]);
  await database.query("UPDATE staff SET last_sign_in_at = now() WHERE id = $1", [staffId]);
  return token;
}

/** Read on every request, so a changed role or a turned-off login takes effect on the next click. */
export async function staffForSession(token: string): Promise<{ id: string; name: string; role: StaffRole } | null> {
  const result = await (await pool()).query<{ id: string; name: string; role: StaffRole }>(
    "SELECT s.id, s.name, s.role FROM staff_sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token_hash = $1 AND x.expires_at > now() AND s.active",
    [digest(token)],
  );
  return result.rows[0] ?? null;
}

export async function endStaffSession(token: string): Promise<void> {
  await (await pool()).query("DELETE FROM staff_sessions WHERE token_hash = $1", [digest(token)]);
}
