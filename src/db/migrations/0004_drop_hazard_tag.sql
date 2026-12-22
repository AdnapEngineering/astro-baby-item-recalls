-- Hazard categories are worked out on each build (hazardTags in src/lib/recalls.ts), so nothing
-- reads this column any more. Unlike the others, run this one AFTER deploying the code: the
-- version before it still reads and writes the column.
DROP INDEX IF EXISTS hazards_tag_idx;
ALTER TABLE hazards DROP COLUMN tag;
