// functions/_lib/session.js
// Server-side sessions. The cookie holds a signed token naming a row in the
// sessions table; signing out deletes the row, so the token stops working
// straight away even if someone kept a copy of it.

import { signJWT, verifyJWT } from "./crypto.js";
import { randomId } from "./helpers.js";
import { ensureSessionsTable } from "./schema.js";

export const SESSION_SECONDS = 7 * 24 * 60 * 60; // matches the cookie's Max-Age

const now = () => Math.floor(Date.now() / 1000);

// Starts a session for the user and returns the token to put in the cookie
export async function createSession(db, userId, secret) {
  await ensureSessionsTable(db);
  const sid = randomId();
  await db.batch([
    db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(sid, userId, now() + SESSION_SECONDS),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()),
  ]);
  return signJWT({ sid, sub: userId }, secret, SESSION_SECONDS);
}

// Returns { sub, email, name, sid } for a valid, unexpired session, else null.
// The name and email come from the database, so they're always current.
export async function getSessionUser(db, token, secret) {
  if (!token) return null;
  const payload = await verifyJWT(token, secret);
  if (!payload?.sid) return null; // includes tokens from before sessions existed
  await ensureSessionsTable(db);
  const row = await db.prepare(`
    SELECT u.id, u.email, u.name FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > ?
  `).bind(payload.sid, now()).first();
  if (!row) return null;
  return { sub: row.id, email: row.email, name: row.name, sid: payload.sid };
}

export async function deleteSession(db, token, secret) {
  if (!token) return;
  const payload = await verifyJWT(token, secret);
  if (!payload?.sid) return;
  await ensureSessionsTable(db);
  await db.prepare("DELETE FROM sessions WHERE id = ?").bind(payload.sid).run();
}
