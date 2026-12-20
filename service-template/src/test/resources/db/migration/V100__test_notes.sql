-- Test only: the "business data" a service saves with JPA, so a test can show that the outbox row is written in
-- the same transaction (OutboxInTheJpaTransactionTest).
CREATE TABLE test_notes (
    id   UUID PRIMARY KEY,
    text TEXT NOT NULL
);
