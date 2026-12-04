// functions/api/loans/out/[id].js
// Edit or delete a loan you made. Changes to the due date, and deleting the
// loan, also apply to the linked record in the borrower's account (if any).
// Changing the borrower's email moves the linked record to the new borrower.

import { json, err, checkFields } from "../../../_lib/helpers.js";
import { ensureLoansInColumns } from "../../../_lib/schema.js";
import { linkedCopyStatement } from "../../../_lib/linking.js";

async function getLoan(env, loanId, userId) {
  return env.DB.prepare(
    "SELECT id FROM loans_out WHERE id = ? AND lender_id = ?"
  ).bind(loanId, userId).first();
}

export async function onRequestPut(context) {
  const { request, env, data, params } = context;
  await ensureLoansInColumns(env.DB);

  const existing = await env.DB.prepare(`
    SELECT lo.borrower_email, lo.loaned_at, lo.returned_at,
           b.title, b.author, b.isbn, b.cover_url
    FROM loans_out lo JOIN books b ON b.id = lo.book_id
    WHERE lo.id = ? AND lo.lender_id = ?
  `).bind(params.id, data.user.sub).first();
  if (!existing) return err("Loan not found", 404);

  let body;
  try {
    body = await request.json();
  } catch {
    return err("Invalid request body");
  }

  const { borrower_name, borrower_email, due_at } = body;
  if (!borrower_name) return err("Borrower name is required");
  const problem = checkFields(body, ["borrower_name", "borrower_email", "due_at"]);
  if (problem) return err(problem);

  const statements = [
    env.DB.prepare(
      "UPDATE loans_out SET borrower_name = ?, borrower_email = ?, due_at = ? WHERE id = ?"
    ).bind(borrower_name.trim(), borrower_email || null, due_at || null, params.id),
  ];

  const sameBorrower =
    (existing.borrower_email || "").toLowerCase() === (borrower_email || "").toLowerCase();
  if (sameBorrower) {
    statements.push(env.DB.prepare(
      "UPDATE loans_in SET due_at = ? WHERE loan_out_id = ?"
    ).bind(due_at || null, params.id));
  } else {
    // The old borrower's copy goes; the new borrower gets one if the book is
    // still out (a returned loan isn't worth adding to someone's list)
    statements.push(env.DB.prepare("DELETE FROM loans_in WHERE loan_out_id = ?").bind(params.id));
    if (!existing.returned_at) {
      const copy = await linkedCopyStatement(env.DB, {
        loanOutId: params.id, book: existing, lender: data.user,
        borrowerEmail: borrower_email, dueAt: due_at, loanedAt: existing.loaned_at,
      });
      if (copy) statements.push(copy);
    }
  }
  await env.DB.batch(statements);

  const loan = await env.DB.prepare(
    "SELECT lo.*, b.title, b.author FROM loans_out lo JOIN books b ON b.id = lo.book_id WHERE lo.id = ?"
  ).bind(params.id).first();

  return json({ loan });
}

export async function onRequestDelete(context) {
  const { env, data, params } = context;
  await ensureLoansInColumns(env.DB);

  if (!(await getLoan(env, params.id, data.user.sub))) return err("Loan not found", 404);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM loans_in WHERE loan_out_id = ?").bind(params.id),
    env.DB.prepare("DELETE FROM loans_out WHERE id = ?").bind(params.id),
  ]);

  return json({ ok: true });
}
