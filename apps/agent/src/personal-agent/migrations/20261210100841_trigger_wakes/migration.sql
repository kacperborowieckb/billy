CREATE TRIGGER turn_traces_no_update
BEFORE UPDATE ON turn_traces
BEGIN SELECT RAISE(ABORT, 'Traces are append-only'); END;
--> statement-breakpoint
CREATE TRIGGER turn_traces_no_recent_delete
BEFORE DELETE ON turn_traces
WHEN OLD.recorded_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM forget_guard)
BEGIN SELECT RAISE(ABORT, 'Traces newer than the retention floor cannot be deleted'); END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_note_added
AFTER INSERT ON notes
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_notes = 1;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_note_changed
AFTER UPDATE OF text, url ON notes
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_notes = 1;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_note_deleted
AFTER DELETE ON notes
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_notes = 1;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_added
AFTER INSERT ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1 AND NEW.extract IS NOT NULL;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_changed
AFTER UPDATE OF name, extract ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_deleted
AFTER DELETE ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1;
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_entry_added
AFTER INSERT ON tracker_entries
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND EXISTS (SELECT 1 FROM json_each(triggers.watched_tracker_ids) WHERE value = NEW.tracker_id);
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_entry_changed
AFTER UPDATE ON tracker_entries
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND EXISTS (SELECT 1 FROM json_each(triggers.watched_tracker_ids) WHERE value = NEW.tracker_id);
END;
--> statement-breakpoint
CREATE TRIGGER trigger_wake_entry_deleted
AFTER DELETE ON tracker_entries
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND EXISTS (SELECT 1 FROM json_each(triggers.watched_tracker_ids) WHERE value = OLD.tracker_id);
END;
