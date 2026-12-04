// functions/auth/reset.js
// Sets a new password using a link from forgot.js, signs out every other
// device, and signs in here.

import { hashPassword, sha256Hex } from "../_lib/crypto.js";
import { json, err, setCookieHeader, checkFields } from "../_lib/helpers.js";
import { ensurePasswordResetsTable, ensureSessionsTable, ensureAuthAttemptsTable } from "../_lib/schema.js";
import { createSession } from "../_lib/session.js";
import { sendEmail } from "../_lib/email.js";
import { passwordChangedEmail } from "../_lib/emails.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return err("Invalid request body");
  }

  const { token, password } = body;
  if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) {
    return err("This reset link isn't valid. Ask for a new one.");
  }
  if (!password) return err("Password is required");
  const problem = checkFields(body, ["password"]);
  if (problem) return err(problem);
  if (password.length < 8) return err("Password must be at least 8 characters");

  await ensurePasswordResetsTable(env.DB);
  await ensureSessionsTable(env.DB);
  await ensureAuthAttemptsTable(env.DB);
  const now = Math.floor(Date.now() / 1000);
  const tokenHash = await sha256Hex(token);

  const user = await env.DB.prepare(`
    SELECT u.id, u.name, u.email FROM password_resets r
    JOIN users u ON u.id = r.user_id
    WHERE r.token_hash = ? AND r.expires_at > ?
  `).bind(tokenHash, now).first();
  if (!user) return err("This reset link has expired or already been used. Ask for a new one.");

  const { hash, salt } = await hashPassword(password);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?").bind(hash, salt, user.id),
    env.DB.prepare("DELETE FROM password_resets WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM auth_attempts WHERE kind = 'login' AND email = ?").bind(user.email),
  ]);

  const sessionToken = await createSession(env.DB, user.id, env.JWT_SECRET);
  context.waitUntil(sendEmail(env, {
    to: user.email,
    ...passwordChangedEmail({ name: user.name, appUrl: new URL(request.url).origin }),
  }));

  return json({ ok: true }, 200, { "Set-Cookie": setCookieHeader(sessionToken) });
}
