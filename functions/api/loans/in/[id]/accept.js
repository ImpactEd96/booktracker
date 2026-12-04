// functions/api/loans/in/[id]/accept.js
// Accepts a loan someone else logged with your email, and trusts that lender
// so their later loans skip this step. (To decline, delete the record: the
// lender's own loan stays as it is.)

import { json, err } from "../../../../_lib/helpers.js";
import { ensureLoansInColumns } from "../../../../_lib/schema.js";

export async function onRequestPost(context) {
  const { env, data, params } = context;
  await ensureLoansInColumns(env.DB);

  const loan = await env.DB.prepare(`
    SELECT li.id, lo.lender_id FROM loans_in li
    LEFT JOIN loans_out lo ON lo.id = li.loan_out_id
    WHERE li.id = ? AND li.owner_id = ?
  `).bind(params.id, data.user.sub).first();
  if (!loan) return err("Loan not found", 404);

  const statements = [
    env.DB.prepare("UPDATE loans_in SET pending = 0 WHERE id = ?").bind(params.id),
  ];
  if (loan.lender_id) {
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO trusted_lenders (borrower_id, lender_id) VALUES (?, ?)"
    ).bind(data.user.sub, loan.lender_id));
  }
  await env.DB.batch(statements);
  return json({ ok: true });
}
