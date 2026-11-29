-- Missing indexes on invitations (group_id and status+expires_at) so loading a group's
-- invitations and the periodic expiry sweep do not scan the whole table.
CREATE INDEX ix_invitations_group ON invitations (group_id);
CREATE INDEX ix_invitations_status_expires ON invitations (status, expires_at);
