-- Devices that asked for reminders. The keys only allow sending to that one device.
CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  -- The app's own address, for opening it from a reminder.
  origin TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

-- Proves to Apple and Google that reminders come from this server. Made here on first use.
CREATE TABLE push_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL
) STRICT;

-- What has been sent, so nothing is sent twice.
CREATE TABLE reminders_sent (
  id TEXT PRIMARY KEY,
  sent_at INTEGER NOT NULL
) STRICT;
