// functions/_lib/email.js
// Sends email through SMTP2GO's HTTP API. Used by the Pages Functions and by
// the reminders Worker (worker/). Needs two settings:
//   SMTP2GO_KEY  secret, from SMTP2GO → Sending → API Keys
//   MAIL_FROM    e.g. "Shelf Life <alerts@yourdomain.com>" — the domain
//                must be verified in SMTP2GO
// Without them (e.g. on your own computer) emails are written to the log
// instead of sent.

const SMTP2GO_URL = "https://api.smtp2go.com/v3/email/send";

// Returns true if SMTP2GO accepted the email. Never throws, so a mail problem
// can't break the request that triggered it.
export async function sendEmail(env, { to, subject, text, html }) {
  if (!env.SMTP2GO_KEY || !env.MAIL_FROM) {
    console.log(`[email not sent: SMTP2GO_KEY or MAIL_FROM not set]\nTo: ${to}\nSubject: ${subject}\n\n${text}`);
    return false;
  }
  try {
    const res = await fetch(SMTP2GO_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Smtp2go-Api-Key": env.SMTP2GO_KEY,
      },
      body: JSON.stringify({
        sender: env.MAIL_FROM,
        to: [to],
        subject,
        text_body: text,
        html_body: html,
      }),
    });
    const body = await res.json().catch(() => ({}));
    // SMTP2GO can answer 200 even when the email failed, so check `failed` too
    if (!res.ok || body?.data?.error || body?.data?.failed > 0) {
      console.error("SMTP2GO send failed:", res.status, JSON.stringify(body?.data ?? body));
      return false;
    }
    return true;
  } catch (e) {
    console.error("SMTP2GO send failed:", e);
    return false;
  }
}
