-- Payments sent in by the phone, waiting for him to say what they were.
-- The message itself is never stored: no account numbers, balances or references.
CREATE TABLE captures (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('upi', 'wallet')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('INR', 'AED')),
  shop TEXT NOT NULL,
  to_person INTEGER NOT NULL CHECK (to_person IN (0, 1)),
  paid_on TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  ignored INTEGER NOT NULL DEFAULT 0 CHECK (ignored IN (0, 1))
) STRICT;

CREATE INDEX captures_by_shop ON captures (shop COLLATE NOCASE, received_at);

-- Only a hash of the key is kept, so the key cannot be read back from here.
CREATE TABLE capture_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_at INTEGER,
  last_result TEXT
) STRICT;
