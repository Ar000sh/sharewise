-- The "business data" of the tests: a handler or a sender writes a row here in the same
-- transaction as its claim or its outbox row, so a test can see what was committed.
CREATE TABLE test_work (
    id      BIGSERIAL PRIMARY KEY,
    content TEXT NOT NULL
);
