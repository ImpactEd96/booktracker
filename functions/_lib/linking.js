// functions/_lib/linking.js
// Copies a loan into the borrower's Borrowed list when the borrower's email
// belongs to an account. The copy is pending (the borrower must accept it)
// unless they've already accepted a loan from this lender, so nobody can fill
// a stranger's list just by typing in their email.

// Returns a prepared INSERT for the borrower's copy, or null if there's no
// matching account. Run it in the same batch as the loan change.
export async function linkedCopyStatement(db, { loanOutId, book, lender, borrowerEmail, dueAt, loanedAt = null }) {
  if (!borrowerEmail) return null;

  const borrower = await db.prepare(
    "SELECT id FROM users WHERE email = ?"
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

  return db.prepare(`
    INSERT INTO loans_in (id, owner_id, title, author, isbn, cover_url, lender_name,
                          lender_email, due_at, loan_out_id, pending, borrowed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
  `).bind(
    crypto.randomUUID(), borrower.id, book.title, book.author, book.isbn ?? null,
    book.cover_url ?? null, lender.name, lender.email, dueAt || null, loanOutId,
    trusted ? 0 : 1, loanedAt
  );
}
