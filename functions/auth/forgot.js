// functions/auth/forgot.js
// "Forgot password": emails a one-time link to reset.html. The answer is the
// same whether or not the email has an account, so this can't be used to
// find out who has one.

import { json, err, validateEmail, checkFields, clientIp } from "../_lib/helpers.js";
import { resetBlocked, recordResetRequest } from "../_lib/ratelimit.js";
import { ensurePasswordResetsTable } from "../_lib/schema.js";
import { sendEmail } from "../_lib/email.js";
import { passwordResetEmail } from "../_lib/emails.js";
import { sha256Hex } from "../_lib/crypto.js";

const RESET_SECONDS = 60 * 60; // links work for an hour

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return err("Invalid request body");
  }

  const { email } = body;
  if (!email) return err("Email is required");
  const problem = checkFields(body, ["email"]);
  if (problem) return err(problem);
  if (!validateEmail(email)) return err("Invalid email address");

  const emailLower = email.toLowerCase();
  const ip = clientIp(request);
  if (await resetBlocked(env.DB, emailLower, ip)) {
    return err("Too many reset requests. Please wait an hour and try again.", 429);
  }
  await recordResetRequest(env.DB, emailLower, ip);

  const user = await env.DB.prepare(
    "SELECT id, name, email FROM users WHERE email = ?"
  ).bind(emailLower).first();

  if (user) {
    await ensurePasswordResetsTable(env.DB);
    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = Array.from(tokenBytes, b => b.toString(16).padStart(2, "0")).join("");
    const now = Math.floor(Date.now() / 1000);

    // Only the newest link works, and expired ones are tidied away
    await env.DB.batch([
      env.DB.prepare("DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?").bind(user.id, now),
      env.DB.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
        .bind(await sha256Hex(token), user.id, now + RESET_SECONDS),
    ]);

    // The token goes after # so it isn't sent to the server or logged when the page loads
    const resetUrl = `${new URL(request.url).origin}/reset.html#token=${token}`;
    context.waitUntil(sendEmail(env, {
      to: user.email,
      ...passwordResetEmail({ name: user.name, resetUrl }),
    }));
  }

  return json({ ok: true });
}
