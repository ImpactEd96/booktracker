// functions/_lib/emails.js
// The wording of every email the app sends. Each function returns
// { subject, text, html }, ready for sendEmail(). Names and titles are typed
// by users, so they're escaped in the HTML version.

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Subjects are one line, and short
function oneLine(str, max = 120) {
  const s = String(str ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// "2027-01-12" → "12 Jan 2027"
function fmtDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  if (!m) return day || "";
  return new Date(Date.UTC(+m[1], m[2] - 1, +m[3]))
    .toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

// paragraphs: plain-text strings; the HTML version escapes them
function build(subject, paragraphs, button = null) {
  const text = [...paragraphs, button ? `${button.label}: ${button.url}` : null, "— Shelf Life"]
    .filter(Boolean).join("\n\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f4ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#222">
  <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
    <div style="font-size:18px;font-weight:600;margin-bottom:20px">📚 Shelf Life</div>
    ${paragraphs.map(p => `<p style="font-size:15px;line-height:1.5;margin:0 0 14px">${esc(p)}</p>`).join("\n    ")}
    ${button ? `<p style="margin:22px 0 6px"><a href="${esc(button.url)}" style="display:inline-block;background:#2f5d50;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-size:15px">${esc(button.label)}</a></p>` : ""}
  </div>
</body></html>`;
  return { subject: oneLine(subject), text, html };
}

export function welcomeEmail({ name, appUrl }) {
  return build("Welcome to Shelf Life", [
    `Hi ${name},`,
    "Your Shelf Life account is ready. Add your books by scanning their barcodes, and keep track of who you've lent them to and what you've borrowed.",
    "When you lend a book to someone who also has an account, enter their email and it will show up in their Borrowed list too.",
    "If you didn't create this account, you can ignore this email.",
  ], { label: "Open Shelf Life", url: `${appUrl}/app.html` });
}

// A lender has logged a loan with this person's email
export function loanLinkedEmail({ name, lenderName, title, author, dueAt, pending, appUrl }) {
  const due = dueAt ? ` It's due back on ${fmtDay(dueAt)}.` : "";
  return build(`${lenderName} lent you "${title}"`, [
    `Hi ${name},`,
    `${lenderName} has logged that they lent you "${title}" by ${author}.${due}`,
    pending
      ? "It's waiting in your Borrowed list. Accept it if that's right, or decline it if not."
      : "It's been added to your Borrowed list.",
  ], { label: pending ? "Review it" : "Open Shelf Life", url: `${appUrl}/app.html` });
}

export function passwordResetEmail({ name, resetUrl }) {
  return build("Reset your Shelf Life password", [
    `Hi ${name},`,
    "Someone asked to reset the password for your Shelf Life account. If it was you, use the link below to choose a new one. It works once, for the next hour.",
    "If it wasn't you, ignore this email. Your password won't change.",
  ], { label: "Choose a new password", url: resetUrl });
}

export function passwordChangedEmail({ name, appUrl }) {
  return build("Your Shelf Life password was changed", [
    `Hi ${name},`,
    "The password for your Shelf Life account was just reset, and any other devices were signed out.",
    "If you didn't do this, reset your password again straight away using \"Forgot password?\" on the sign-in page.",
  ], { label: "Sign in", url: `${appUrl}/login.html` });
}

export function overdueBorrowerEmail({ name, lenderName, title, dueAt, appUrl }) {
  return build(`Reminder: "${title}" is overdue`, [
    `Hi ${name},`,
    `"${title}", which you borrowed from ${lenderName}, was due back on ${fmtDay(dueAt)}.`,
    "If you've already returned it, mark it returned in Shelf Life and the reminders will stop.",
  ], { label: "Open Shelf Life", url: `${appUrl}/app.html` });
}

export function overdueLenderEmail({ name, borrowerName, title, dueAt, appUrl }) {
  return build(`"${title}" is overdue from ${borrowerName}`, [
    `Hi ${name},`,
    `"${title}", which you lent to ${borrowerName}, was due back on ${fmtDay(dueAt)}.`,
    "Once you get it back, mark it returned and the reminders will stop. Or change the due date to give them longer.",
  ], { label: "Open Shelf Life", url: `${appUrl}/app.html` });
}
