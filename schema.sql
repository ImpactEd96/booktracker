-- BookTracker D1 Schema
-- Run with: npx wrangler d1 execute booktracker-db --file=schema.sql

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at    TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS books (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  author      TEXT NOT NULL,
  isbn        TEXT,
  cover_url   TEXT,
  notes       TEXT,
  created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS loans_out (
  id           TEXT PRIMARY KEY,
  book_id      TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  lender_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  borrower_name TEXT NOT NULL,
  borrower_email TEXT,
  loaned_at    TEXT DEFAULT (datetime('now')),
  due_at       TEXT,
  returned_at  TEXT,
  reminded_at  TEXT   -- local date of the last overdue reminder email
);

CREATE TABLE IF NOT EXISTS loans_in (
  id           TEXT PRIMARY KEY,
  owner_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  author       TEXT NOT NULL,
  isbn         TEXT,
  cover_url    TEXT,
  lender_name  TEXT NOT NULL,
  lender_email TEXT,
  borrowed_at  TEXT DEFAULT (datetime('now')),
  due_at       TEXT,
  returned_at  TEXT,
  loan_out_id  TEXT,  -- set when created from someone else's loan (loans_out.id)
  pending      INTEGER NOT NULL DEFAULT 0  -- 1 until the borrower accepts a linked loan
);

-- Lenders each borrower has accepted a linked loan from; their later loans
-- skip the accept step
CREATE TABLE IF NOT EXISTS trusted_lenders (
  borrower_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lender_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (borrower_id, lender_id)
);

-- One-time "forgot password" links (only a hash of each token is kept)
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL -- unix seconds
);

-- Signed-in sessions; signing out deletes the row
CREATE TABLE IF NOT EXISTS sessions (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  expires_at   INTEGER NOT NULL -- unix seconds
);

-- Recent failed sign-ins and sign-up attempts, for rate limiting
CREATE TABLE IF NOT EXISTS auth_attempts (
  kind         TEXT NOT NULL,   -- 'login' or 'signup'
  email        TEXT,
  ip           TEXT,
  attempted_at INTEGER NOT NULL -- unix seconds
);

CREATE INDEX IF NOT EXISTS idx_books_owner ON books(owner_id);
CREATE INDEX IF NOT EXISTS idx_loans_out_lender ON loans_out(lender_id);
CREATE INDEX IF NOT EXISTS idx_loans_out_book ON loans_out(book_id);
CREATE INDEX IF NOT EXISTS idx_loans_in_owner ON loans_in(owner_id);
CREATE INDEX IF NOT EXISTS idx_auth_attempts_time ON auth_attempts(attempted_at);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
