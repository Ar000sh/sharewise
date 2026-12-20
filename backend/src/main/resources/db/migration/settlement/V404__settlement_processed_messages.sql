-- The messages the settlement module has processed (design 2026-12-19): every listener claims the event's
-- message id here, in the same transaction as its work, and skips a message that is already here.
CREATE TABLE settlement_processed_messages
(
  message_id   UUID PRIMARY KEY,         -- the primary key refuses a second delivery of the same message
  processed_at TIMESTAMPTZ NOT NULL
);
