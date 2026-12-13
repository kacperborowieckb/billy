ALTER TABLE `notes` ADD `replaced_by_note_id` text REFERENCES notes(note_id);--> statement-breakpoint
CREATE TRIGGER trigger_wake_note_replaced
AFTER UPDATE OF replaced_by_note_id ON notes
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_notes = 1;
END;
