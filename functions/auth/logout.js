// functions/auth/logout.js
// Ends the session on the server as well as clearing the cookie, so a copy of
// the token can't be used afterwards.

import { json, clearCookieHeader, getCookieToken } from "../_lib/helpers.js";
import { deleteSession } from "../_lib/session.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  await deleteSession(env.DB, getCookieToken(request), env.JWT_SECRET);
  return json({ ok: true }, 200, { "Set-Cookie": clearCookieHeader() });
}
