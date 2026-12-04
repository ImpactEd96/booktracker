// worker/src/index.js
// Once a day, emails about loans that are past their due date:
//   - the lender, always (they have an account)
//   - the borrower, only if they have an account and accepted the loan.
//     Borrower emails are typed in by lenders, so emailing anyone else would
//     let users make the app send mail to strangers.
// A loan is reminded about on its first overdue day, then every
// REMIND_EVERY_DAYS days until it's returned or its due date changes.

import { ensureLoansInColumns } from "../../functions/_lib/schema.js";
import { sendEmail } from "../../functions/_lib/email.js";
import { overdueBorrowerEmail, overdueLenderEmail } from "../../functions/_lib/emails.js";

const REMIND_EVERY_DAYS = 7;
// Each email is one outgoing request, and a Worker run can only make so many
// (50 on the free plan). Up to 2 emails per loan; any left over go tomorrow.
const MAX_LOANS_PER_RUN = 20;

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendOverdueReminders(env));
  },
};

export async function sendOverdueReminders(env) {
  await ensureLoansInColumns(env.DB);
  const today = localDate(env.TIMEZONE || "Australia/Adelaide");
  const remindAgainBefore = addDays(today, -(REMIND_EVERY_DAYS - 1));
  const appUrl = (env.APP_URL || "").replace(/\/$/, "");

  // Overdue = the due date has passed (a book due today isn't overdue yet)
  const { results } = await env.DB.prepare(`
    SELECT lo.id, lo.borrower_name, lo.due_at, b.title,
           lender.name AS lender_name, lender.email AS lender_email,
           borrower.name AS borrower_account_name, borrower.email AS borrower_account_email
    FROM loans_out lo
    JOIN books b ON b.id = lo.book_id
    JOIN users lender ON lender.id = lo.lender_id
    LEFT JOIN loans_in li ON li.id = (
      SELECT id FROM loans_in WHERE loan_out_id = lo.id AND pending = 0 AND returned_at IS NULL LIMIT 1)
    LEFT JOIN users borrower ON borrower.id = li.owner_id AND borrower.id <> lo.lender_id
    WHERE lo.returned_at IS NULL
      AND lo.due_at IS NOT NULL AND lo.due_at < ?
      AND (lo.reminded_at IS NULL OR lo.reminded_at < ?)
    ORDER BY lo.due_at
    LIMIT ?
  `).bind(today, remindAgainBefore, MAX_LOANS_PER_RUN).all();

  let sent = 0;
  for (const loan of results) {
    const lenderOk = await sendEmail(env, {
      to: loan.lender_email,
      ...overdueLenderEmail({
        name: loan.lender_name, borrowerName: loan.borrower_name,
        title: loan.title, dueAt: loan.due_at, appUrl,
      }),
    });
    if (loan.borrower_account_email) {
      await sendEmail(env, {
        to: loan.borrower_account_email,
        ...overdueBorrowerEmail({
          name: loan.borrower_account_name, lenderName: loan.lender_name,
          title: loan.title, dueAt: loan.due_at, appUrl,
        }),
      });
    }
    // If the lender's email didn't go (e.g. SMTP2GO was down), try again tomorrow
    if (lenderOk) {
      await env.DB.prepare("UPDATE loans_out SET reminded_at = ? WHERE id = ?").bind(today, loan.id).run();
      sent++;
    }
  }
  console.log(`Overdue reminders: ${results.length} overdue loan(s) due a reminder, ${sent} reminded`);
}

// Today's date where the users live, as YYYY-MM-DD
function localDate(timeZone) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date());
}

function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
