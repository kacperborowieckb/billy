DROP TRIGGER journal_entries_no_update;
--> statement-breakpoint
CREATE TRIGGER journal_entries_no_update
BEFORE UPDATE ON journal_entries
WHEN NOT EXISTS (SELECT 1 FROM forget_guard)
  OR NEW.sequence IS NOT OLD.sequence
  OR NEW.owner_id IS NOT OLD.owner_id
  OR NEW.recorded_at IS NOT OLD.recorded_at
  OR NEW.kind IS NOT OLD.kind
  OR NEW.event_id IS NOT OLD.event_id
BEGIN SELECT RAISE(ABORT, 'The Journal is append-only'); END;
--> statement-breakpoint
DROP TRIGGER turn_traces_no_recent_delete;
--> statement-breakpoint
CREATE TRIGGER turn_traces_no_recent_delete
BEFORE DELETE ON turn_traces
WHEN OLD.recorded_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM forget_guard)
BEGIN SELECT RAISE(ABORT, 'Traces newer than the retention floor cannot be deleted'); END;
