CREATE TRIGGER trigger_wake_tracker_deleted
AFTER DELETE ON trackers
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND EXISTS (SELECT 1 FROM json_each(triggers.watched_tracker_ids) WHERE value = OLD.tracker_id);
END;
