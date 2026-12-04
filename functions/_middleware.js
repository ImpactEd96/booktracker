// functions/_middleware.js
// Protects all /api/* routes — passes through /auth/* unauthenticated

import { getSessionUser } from "./_lib/session.js";
import { getCookieToken, err } from "./_lib/helpers.js";

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);

  if (!url.pathname.startsWith("/api/")) {
    return next();
  }

  const user = await getSessionUser(env.DB, getCookieToken(request), env.JWT_SECRET);
  if (!user) return err("Unauthorised", 401);

  context.data.user = user;
  return next();
}
