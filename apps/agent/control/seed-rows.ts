import type { SelfStartedKind } from "../src/goal-lesson/goal-lesson-values.ts";
import type { JournalRecord } from "../src/journal/journal-record.ts";
import type { OutcomeLabel } from "../src/personal-agent/storage-values.ts";

export interface SeedRow {
  readonly table: string;
  readonly values: Readonly<Record<string, string | number | null>>;
}

export const seededOwnerText = "Seeded words of the Owner";

interface SeededSchedule {
  readonly scheduleId: string;
  readonly action: string;
  readonly text: string;
}

interface SeededOwnerMessage {
  readonly eventId: string;
  readonly at: string;
  readonly repliedTo?: string;
}

interface SeededProactiveMessage {
  readonly eventId: string;
  readonly scheduleId: string;
  readonly at: string;
  readonly kind: string | null;
  readonly label: string | null;
  readonly connectedEventId?: string;
}

interface SeededHelp {
  readonly helpId: string;
  readonly kind: string;
  readonly lookEventId: string;
  readonly messageEventId: string;
  readonly at: string;
  readonly answer: string | null;
  readonly selfStartedKind?: SelfStartedKind;
  readonly label?: OutcomeLabel;
}

export interface SeededUsage {
  readonly at: string;
  readonly task: string;
  readonly eventId: string;
  readonly costUsd: number | null;
  readonly tokens?: readonly [input: number, cached: number, output: number];
}

export const scheduleRow = (
  ownerId: string,
  { scheduleId, action, text }: SeededSchedule
): SeedRow => ({
  table: "schedules",
  values: {
    schedule_id: scheduleId,
    owner_id: ownerId,
    action,
    set_by: "agent",
    text,
    next_due_at: "2026-01-01T00:00:00.000Z",
    state: "done",
    source_event_id: scheduleId,
    request_key: scheduleId,
    created_at: "2026-01-01T00:00:00.000Z",
    changed_at: "2026-01-01T00:00:00.000Z",
  },
});

export const ownerMessageRow = ({
  eventId,
  at,
  repliedTo,
}: SeededOwnerMessage): SeedRow => ({
  table: "inbox_events",
  values: {
    event_id: eventId,
    kind: "OwnerMessage",
    channel: "telegram",
    channel_update_id: eventId,
    conversation_id: "seed",
    channel_message_id: `message-${eventId}`,
    replied_to_channel_message_id: repliedTo ?? null,
    text: seededOwnerText,
    sent_at: at,
    received_at: at,
    state: "done",
  },
});

const firedRow = (
  eventId: string,
  scheduleId: string,
  at: string
): SeedRow => ({
  table: "inbox_events",
  values: {
    event_id: eventId,
    kind: "ScheduleFired",
    schedule_id: scheduleId,
    due_at: at,
    received_at: at,
    state: "done",
  },
});

export const journalRow = (
  ownerId: string,
  at: string,
  record: JournalRecord & { readonly eventId: string }
): SeedRow => ({
  table: "journal_entries",
  values: {
    owner_id: ownerId,
    recorded_at: at,
    kind: record._tag,
    event_id: record.eventId,
    record: JSON.stringify(record),
  },
});

export const proactiveRows = ({
  eventId,
  scheduleId,
  at,
  kind,
  label,
  connectedEventId,
}: SeededProactiveMessage): readonly SeedRow[] => [
  firedRow(eventId, scheduleId, at),
  {
    table: "proactive_messages",
    values: {
      event_id: eventId,
      sent_message_id: `sent-${eventId}`,
      open_loop_ids: "[]",
      planned_at: at,
      sent_at: at,
      window_ends_at: at,
      connected_event_id: connectedEventId ?? null,
      outcome_label: label,
      kind,
    },
  },
];

export const helpRow = ({
  helpId,
  kind,
  lookEventId,
  messageEventId,
  at,
  answer,
  selfStartedKind,
  label,
}: SeededHelp): SeedRow => ({
  table: "goal_helps",
  values: {
    help_id: helpId,
    goal_plan_id: "seed-goal",
    look_event_id: lookEventId,
    kind,
    text: seededOwnerText,
    trust_level: "owner",
    source_ids: "[]",
    urgent: 0,
    created_at: at,
    message_event_id: messageEventId,
    told_at: at,
    answer,
    self_started_kind: selfStartedKind ?? null,
    label: label ?? null,
    labelled_at: label === undefined ? null : at,
  },
});

export const usageRow = (
  ownerId: string,
  { at, task, eventId, costUsd, tokens }: SeededUsage
): SeedRow => ({
  table: "model_usage",
  values: {
    owner_id: ownerId,
    recorded_at: at,
    task,
    event_id: eventId,
    model_id: tokens === undefined ? null : "seeded-model",
    input_tokens: tokens?.[0] ?? null,
    cached_input_tokens: tokens?.[1] ?? null,
    output_tokens: tokens?.[2] ?? null,
    cost_usd: costUsd,
  },
});

export const insertOf = ({ table, values }: SeedRow) => ({
  statement: `INSERT INTO ${table} (${Object.keys(values).join(", ")}) VALUES (${Object.keys(
    values
  )
    .map(() => "?")
    .join(", ")})`,
  bindings: Object.values(values),
});

export const goalJobRow = (
  ownerId: string,
  jobId: string,
  at: string
): SeedRow => ({
  table: "background_jobs",
  values: {
    job_id: jobId,
    owner_id: ownerId,
    origin: "goal_plan",
    status: "done",
    workflow_instance_id: jobId,
    start_event_id: `look-of-${jobId}`,
    subject_id: `plan-of-${jobId}`,
    trust_level: "owner",
    source_connections: "[]",
    got_untrusted_file_text: 0,
    steps_done: 1,
    started_at: at,
    ended_at: at,
  },
});
