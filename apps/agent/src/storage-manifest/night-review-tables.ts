import {
  deleteRows,
  exportNone,
  exportRows,
  keepBecause,
  noOwnerContent,
  perOwnerObject,
  tableEntry,
} from "./storage-entry-builders.ts";
import type { StorageEntry } from "./storage-entry.ts";

const stepStateReason =
  "Inbox sequence numbers, the Event id and the time of the last judged Proactive Message, the id and the end of the response window of the last judged Goal Help, the time and the id of the last reviewed Note (a Forget of the Note clears the id), the time of the last reviewed Profile fact, a hash of Routine numbers, the Event id of the last run, its result, and counts";

export const nightReviewTables: readonly StorageEntry[] = [
  tableEntry("personal-agent", "night_review_steps", {
    scope: perOwnerObject,
    content: noOwnerContent(stepStateReason),
    forget: keepBecause(stepStateReason),
    export: exportNone(stepStateReason),
  }),
  tableEntry("personal-agent", "night_review_changes", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "The kind and the time of a change, its Note ids, the Event id of the Owner message behind it, and the Event id and the time of the Brief that names it"
    ),
    forget: deleteRows("note_ids", "message_event_id"),
    export: exportRows,
  }),
  tableEntry("personal-agent", "follow_up_habits", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A habit id, a habit and a part of the week from closed lists, and a time"
    ),
    forget: keepBecause(
      "A habit names no record. After a Forget of its follow-ups, the next Night Review counts again and removes a habit whose pattern is gone"
    ),
    export: exportRows,
  }),
  tableEntry("personal-agent", "profile_questions", {
    scope: perOwnerObject,
    content: noOwnerContent(
      "A Profile entry id, the Event ids of the Turn and the Brief behind the question, and times"
    ),
    forget: deleteRows("entry_id", "turn_event_id"),
    export: exportRows,
  }),
];
