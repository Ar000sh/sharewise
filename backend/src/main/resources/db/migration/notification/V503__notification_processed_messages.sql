-- The messages the notification module has processed (design 2026-12-19): every listener claims the event's
-- message id here, in the same transaction as its work, and skips a message that is already here.
CREATE TABLE notification_processed_messages
(
  message_id   UUID PRIMARY KEY,         -- the primary key refuses a second delivery of the same message
  processed_at TIMESTAMPTZ NOT NULL
);

-- Duplicates are refused by message id now; two facts with the same content (a person who joins, leaves and joins
-- again in one instant) are two entries.
ALTER TABLE notifications DROP CONSTRAINT uq_notifications_event;
