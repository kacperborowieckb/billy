CREATE TRIGGER file_copy_of_note
AFTER INSERT ON journal_entries
WHEN NEW.kind = 'NoteCaptured' OR (NEW.kind = 'NoteUpdated' AND json_extract(NEW.record, '$.change') IN ('text', 'text_and_links'))
BEGIN
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT file_id, json_extract(NEW.record, '$.noteId') FROM file_text_reads WHERE event_id = NEW.event_id;
END;
--> statement-breakpoint
CREATE TRIGGER file_copy_of_schedule
AFTER INSERT ON journal_entries
WHEN NEW.kind = 'ScheduleSet' OR (NEW.kind = 'ScheduleChanged' AND json_extract(NEW.record, '$.changesText'))
BEGIN
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT file_id, json_extract(NEW.record, '$.scheduleId') FROM file_text_reads WHERE event_id = NEW.event_id;
END;
--> statement-breakpoint
CREATE TRIGGER file_copy_of_tracker_entry
AFTER INSERT ON tracker_entries
BEGIN
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT file_id, NEW.entry_id FROM file_text_reads WHERE event_id = NEW.source_event_id;
END;
--> statement-breakpoint
CREATE TRIGGER file_copy_of_entry_revision
AFTER INSERT ON entry_revisions
BEGIN
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT file_id, NEW.entry_id FROM file_text_reads WHERE event_id = NEW.source_event_id;
END;
--> statement-breakpoint
CREATE TRIGGER file_copies_before_text_read
AFTER INSERT ON file_text_reads
BEGIN
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT NEW.file_id, json_extract(j.record, '$.noteId') FROM journal_entries AS j
    WHERE j.event_id = NEW.event_id AND (j.kind = 'NoteCaptured' OR (j.kind = 'NoteUpdated' AND json_extract(j.record, '$.change') IN ('text', 'text_and_links')));
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT NEW.file_id, json_extract(j.record, '$.scheduleId') FROM journal_entries AS j
    WHERE j.event_id = NEW.event_id AND (j.kind = 'ScheduleSet' OR (j.kind = 'ScheduleChanged' AND json_extract(j.record, '$.changesText')));
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT NEW.file_id, entry_id FROM tracker_entries WHERE source_event_id = NEW.event_id;
  INSERT OR IGNORE INTO file_record_copies (file_id, record_id)
  SELECT NEW.file_id, entry_id FROM entry_revisions WHERE source_event_id = NEW.event_id;
END;
--> statement-breakpoint
CREATE TRIGGER file_text_read_in_progress
AFTER INSERT ON turn_progress
BEGIN
  INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
  SELECT file_id, NEW.event_id FROM file_record_copies WHERE instr(NEW.message, record_id) > 0;
END;
--> statement-breakpoint
CREATE TRIGGER file_text_read_in_context
AFTER INSERT ON turn_context_blocks
BEGIN
  INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
  SELECT file_id, NEW.event_id FROM file_record_copies WHERE instr(NEW.text, record_id) > 0;
END;
--> statement-breakpoint
CREATE TRIGGER file_text_read_in_proactive
AFTER INSERT ON proactive_messages
BEGIN
  INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
  SELECT file_id, NEW.event_id FROM file_record_copies WHERE instr(NEW.open_loop_ids, record_id) > 0;
END;
--> statement-breakpoint
CREATE TRIGGER file_text_read_in_fired_schedule
AFTER INSERT ON journal_entries
WHEN NEW.kind = 'ScheduleFired'
BEGIN
  INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
  SELECT file_id, NEW.event_id FROM file_record_copies WHERE record_id = json_extract(NEW.record, '$.scheduleId');
END;
