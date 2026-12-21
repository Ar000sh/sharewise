-- The tables of the messaging library (messaging/, its V1), for the modulith as one more user of it: messages to
-- the services moved out of it wait in outbox, received messages are claimed in processed_messages
-- (docs/specs/2026-12-20-microservices-tooling/design.md, section 3).

-- Messages waiting to be sent (transactional outbox). A row is written in the same transaction as the data it is
-- about; the relay sends it and sets sent_at. position keeps the order rows were added in.
CREATE TABLE outbox (
    message_id     UUID PRIMARY KEY,
    position       BIGSERIAL NOT NULL,
    exchange       TEXT NOT NULL,
    routing_key    TEXT NOT NULL,
    type           TEXT NOT NULL,
    version        INT NOT NULL,
    correlation_id TEXT,
    payload        JSONB NOT NULL,
    occurred_at    TIMESTAMPTZ NOT NULL,
    sent_at        TIMESTAMPTZ
);

-- The relay reads only unsent rows, in the order they were added.
CREATE INDEX outbox_unsent ON outbox (position) WHERE sent_at IS NULL;

-- The ids of the messages this service has processed (idempotent receiver). The claim is written in the same
-- transaction as the handler's work; a second delivery of the same id finds it and is skipped.
CREATE TABLE processed_messages (
    message_id   UUID PRIMARY KEY,
    processed_at TIMESTAMPTZ NOT NULL
);
