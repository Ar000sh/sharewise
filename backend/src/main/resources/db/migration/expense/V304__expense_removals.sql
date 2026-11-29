-- Historical removal keeps the expense row while recording who removed it and why.
ALTER TABLE expenses ADD COLUMN removal_reason VARCHAR(500);
ALTER TABLE expenses ADD COLUMN removed_at TIMESTAMPTZ;
