// functions/_lib/linking.js
// Copies a loan into the borrower's Borrowed list when the borrower's email
// belongs to an account. The copy is pending (the borrower must accept it)
// unless they've already accepted a loan from this lender, so nobody can fill
// a stranger's list just by typing in their email.

import { sendEmail } from "./email.js";
import { loanLinkedEmail } from "./emails.js";
import { loanEmailBlocked, recordLoanEmail } from "./ratelimit.js";

// Returns { statement, borrower, pending } for the borrower's copy, or null if
// there's no matching account. Run `statement` in the same batch as the loan
// change, then pass the result to emailBorrower().
export async function linkedCopyStatement(db, { loanOutId, book, lender, borrowerEmail, dueAt, loanedAt = null }) {
  if (!borrowerEmail) return null;

  const borrower = await db.prepare(
    "SELECT id, name, email FROM users WHERE email = ?"
  ).bind(borrowerEmail.toLowerCase()).first();
  if (!borrower) return null;

  // Trusted if they've accepted a loan from this lender (recorded on accept),
  // or still have a linked loan from before accepting existed
  const trusted = borrower.id === lender.sub || await db.prepare(`
    SELECT 1 FROM trusted_lenders WHERE borrower_id = ?1 AND lender_id = ?2
    UNION ALL
    SELECT 1 FROM loans_in li JOIN loans_out lo ON lo.id = li.loan_out_id
    WHERE li.owner_id = ?1 AND lo.lender_id = ?2 AND li.pending = 0
    LIMIT 1
  `).bind(borrower.id, lender.sub).first();

  const statement = db.prepare(`
    INSERT INTO loans_in (id, owner_id, title, author, isbn, cover_url, lender_name,
                          lender_email, due_at, loan_out_id, pending, borrowed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
  `).bind(
    crypto.randomUUID(), borrower.id, book.title, book.author, book.isbn ?? null,
    book.cover_url ?? null, lender.name, lender.email, dueAt || null, loanOutId,
    trusted ? 0 : 1, loanedAt
  );
  return { statement, borrower, pending: !trusted, self: borrower.id === lender.sub };
}

// Tells the borrower about the loan by email. Call through context.waitUntil()
// so the response doesn't wait for it.
export async function emailBorrower(context, copy, { book, lender, dueAt }) {
  if (!copy || copy.self) return;
  const db = context.env.DB;
  if (await loanEmailBlocked(db, lender.sub)) return;
  await recordLoanEmail(db, copy.borrower.email, lender.sub);
  await sendEmail(context.env, {
    to: copy.borrower.email,
    ...loanLinkedEmail({
      name: copy.borrower.name, lenderName: lender.name, title: book.title,
      author: book.author, dueAt, pending: copy.pending,
      appUrl: new URL(context.request.url).origin,
    }),
  });
}
