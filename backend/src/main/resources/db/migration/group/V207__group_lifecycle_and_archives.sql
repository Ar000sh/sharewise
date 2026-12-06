-- Unified group lifecycle: orthogonal workspace archiving, period closure snapshots with audit history, and cascade cleanup for deleting unused groups.
ALTER TABLE groups
    ADD COLUMN archived BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN archived_at TIMESTAMPTZ,
    ADD COLUMN archived_by UUID,
    ADD COLUMN lifecycle_revision BIGINT NOT NULL DEFAULT 0;

UPDATE groups SET status = 'CLOSED', archived = TRUE WHERE status = 'ARCHIVED';

ALTER TABLE groups DROP CONSTRAINT IF EXISTS group_lifecycle_status;
ALTER TABLE groups ADD CONSTRAINT group_lifecycle_status CHECK (status IN ('OPEN', 'CLOSED_FOR_SETTLEMENT', 'CLOSED'));

DO $$
DECLARE r RECORD;
BEGIN
    FOR r IN (
        SELECT tc.table_name, tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.constraint_column_usage ccu USING (constraint_schema, constraint_name)
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = current_schema()
          AND tc.table_name IN ('memberships', 'invitations')
          AND ccu.table_name = 'groups'
    ) LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.table_name, r.constraint_name);
    END LOOP;
END $$;

ALTER TABLE memberships ADD CONSTRAINT fk_memberships_group FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;
ALTER TABLE invitations ADD CONSTRAINT fk_invitations_group FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE;

CREATE TABLE group_archives (
    id UUID PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    archive_version INTEGER NOT NULL,
    closed_by UUID NOT NULL,
    closed_at TIMESTAMPTZ NOT NULL,
    snapshot TEXT NOT NULL,
    UNIQUE (group_id, archive_version)
);

CREATE TABLE group_lifecycle_entries (
    id UUID PRIMARY KEY,
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    action VARCHAR(255) NOT NULL,
    actor UUID NOT NULL,
    reason VARCHAR(500) NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    revision BIGINT NOT NULL,
    UNIQUE (group_id, revision)
);
