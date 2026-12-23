-- Amounts are whole paise or fils. Days are YYYY-MM-DD text. Rates are rupees per dirham.

CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('spend', 'refund', 'payback')),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('INR', 'AED')),
  rate REAL NOT NULL CHECK (rate > 0),
  category TEXT NOT NULL,
  note TEXT NOT NULL,
  spent_on TEXT NOT NULL,
  pace TEXT NOT NULL CHECK (pace IN ('normal', 'spread', 'excluded')),
  refund_of TEXT,
  owed INTEGER NOT NULL DEFAULT 0 CHECK (owed >= 0 AND owed <= amount),
  owed_by TEXT NOT NULL DEFAULT '',
  subscription_id TEXT,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
) STRICT;

CREATE INDEX expenses_by_day ON expenses (spent_on);

CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'bill')),
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0),
  currency TEXT NOT NULL CHECK (currency IN ('INR', 'AED')),
  category TEXT NOT NULL,
  cycle TEXT NOT NULL CHECK (cycle IN ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_renewal TEXT NOT NULL,
  anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
  trial INTEGER NOT NULL CHECK (trial IN (0, 1)),
  cancel_by TEXT,
  cancel_url TEXT,
  cancelled_on TEXT,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
) STRICT;

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL
) STRICT;

CREATE TABLE category_rules (
  word TEXT PRIMARY KEY,
  category TEXT NOT NULL
) STRICT;

CREATE TABLE market_rates (
  day TEXT PRIMARY KEY,
  rate REAL NOT NULL CHECK (rate > 0),
  fetched_at INTEGER NOT NULL
) STRICT;

-- When the rate source was last asked, even if it failed.
CREATE TABLE rate_check (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  at INTEGER NOT NULL
) STRICT;
INSERT INTO rate_check (id, at) VALUES (1, 0);

CREATE TABLE login_failures (
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT;

CREATE INDEX login_failures_by_ip ON login_failures (ip, at);
