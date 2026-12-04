// functions/_lib/schema.js
// Brings databases created from an older schema.sql up to date. Each check
// runs at most once per Worker instance, and is safe if several instances
// try at the same time.

const LOANS_IN_COLUMNS = {
  isbn: "TEXT",
  cover_url: "TEXT",
  loan_out_id: "TEXT",
  // 1 while a linked loan waits for the borrower to accept it. Records that
  // existed before this column count as accepted.
  pending: "INTEGER NOT NULL DEFAULT 0",
};

const LOANS_OUT_COLUMNS = {
  // Local date of the last overdue reminder (see worker/). Cleared when the
  // due date changes, so a new due date gets reminders of its own.
  reminded_at: "TEXT",
};

let loansInReady = null;
let authAttemptsReady = null;
let sessionsReady = null;
let passwordResetsReady = null;

// Brings both loan tables up to date (the name is older than loans_out's columns)
export function ensureLoansInColumns(db) {
  if (!loansInReady) {
    loansInReady = (async () => {
      await addMissingColumns(db, "loans_out", LOANS_OUT_COLUMNS);
      const added = await addMissingColumns(db, "loans_in", LOANS_IN_COLUMNS);
      if (added.includes("loan_out_id")) await linkExistingLoans(db);
      // Lenders each borrower has accepted a loan from (see linking.js)
      await db.prepare(`CREATE TABLE IF NOT EXISTS trusted_lenders (
        borrower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        lender_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY (borrower_id, lender_id))`).run();
    })().catch((e) => {
      loansInReady = null; // try again on the next request
      throw e;
    });
  }
  return loansInReady;
}

// Failed sign-ins and sign-ups, used to limit attempts (see ratelimit.js)
export function ensureAuthAttemptsTable(db) {
  if (!authAttemptsReady) {
    authAttemptsReady = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS auth_attempts (
        kind TEXT NOT NULL, email TEXT, ip TEXT, attempted_at INTEGER NOT NULL)`),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_auth_attempts_time ON auth_attempts(attempted_at)"),
    ]).catch((e) => {
      authAttemptsReady = null;
      throw e;
    });
  }
  return authAttemptsReady;
}

// Signed-in sessions (see session.js)
export function ensureSessionsTable(db) {
  if (!sessionsReady) {
    sessionsReady = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
        expires_at INTEGER NOT NULL)`),
      db.prepare("CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)"),
    ]).catch((e) => {
      sessionsReady = null;
      throw e;
    });
  }
  return sessionsReady;
}

// One-time "forgot password" links. Only a hash of each token is stored.
export function ensurePasswordResetsTable(db) {
  if (!passwordResetsReady) {
    passwordResetsReady = db.prepare(`CREATE TABLE IF NOT EXISTS password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL)`).run().catch((e) => {
      passwordResetsReady = null;
      throw e;
    });
  }
  return passwordResetsReady;
}

// Adds any missing columns and returns the names of the ones it added
async function addMissingColumns(db, table, columns) {
  const { results } = await db.prepare(`PRAGMA table_info(${table})`).all();
  const existing = new Set(results.map((col) => col.name));
  const added = [];

  for (const [name, type] of Object.entries(columns)) {
    if (existing.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`).run();
      added.push(name);
    } catch (e) {
      // Another instance may have added it between our check and now
      if (!/duplicate column/i.test(String(e?.message ?? e))) throw e;
    }
  }
  return added;
}

// Borrowed-book records that were created automatically from someone else's
// loan (before loan_out_id existed) get linked to that loan, and their
// "returned" status is brought in line. Runs once, when the column is added.
async function linkExistingLoans(db) {
  try {
    await db.batch([
      db.prepare(`
        UPDATE loans_in SET loan_out_id = (
          SELECT lo.id FROM loans_out lo
          JOIN books b ON b.id = lo.book_id
          JOIN users lender ON lender.id = lo.lender_id
          JOIN users borrower ON borrower.email = lower(lo.borrower_email)
          WHERE borrower.id = loans_in.owner_id
            AND lender.email = lower(loans_in.lender_email)
            AND b.title = loans_in.title
            AND b.author = loans_in.author
            -- both records were created by the same request, so within moments
            AND abs(julianday(lo.loaned_at) - julianday(loans_in.borrowed_at)) < 5.0 / 1440
          LIMIT 1
        )
        WHERE loan_out_id IS NULL AND lender_email IS NOT NULL`),
      db.prepare(`
        UPDATE loans_in SET returned_at = (
          SELECT lo.returned_at FROM loans_out lo WHERE lo.id = loans_in.loan_out_id)
        WHERE returned_at IS NULL AND loan_out_id IS NOT NULL
          AND (SELECT lo.returned_at FROM loans_out lo WHERE lo.id = loans_in.loan_out_id) IS NOT NULL`),
      db.prepare(`
        UPDATE loans_out SET returned_at = (
          SELECT li.returned_at FROM loans_in li
          WHERE li.loan_out_id = loans_out.id AND li.returned_at IS NOT NULL LIMIT 1)
        WHERE returned_at IS NULL
          AND EXISTS (SELECT 1 FROM loans_in li
                      WHERE li.loan_out_id = loans_out.id AND li.returned_at IS NOT NULL)`),
    ]);
  } catch (e) {
    // Not worth breaking the Borrowed list over — old records just stay unlinked
    console.error("Linking existing loans failed:", e);
  }
}
