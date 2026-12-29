import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { PageUpdate } from "../billy-page/page-update.ts";
import { valueIn } from "../check-values.ts";
import type { SendOutcomeName } from "../form-send/send-outcome.ts";
import type { PartResult } from "../job-part/part-result.ts";
import { partStatuses } from "../job-part/part-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { trustLevels } from "../personal-agent/storage-values.ts";
import type { FormReport } from "../prepared-form/prepared-form.ts";
import {
  jobMessageKinds,
  jobMessageStates,
  jobOrigins,
  jobStatuses,
} from "./background-job-values.ts";
import type { JobMessageItem } from "./job-message-items.ts";
import type { JobWait } from "./job-wait.ts";

export const backgroundJobs = sqliteTable(
  "background_jobs",
  {
    jobId: text("job_id").primaryKey(),
    ownerId: text("owner_id").$type<OwnerId>().notNull(),
    origin: text("origin", { enum: jobOrigins }).notNull(),
    status: text("status", { enum: jobStatuses }).notNull(),
    workflowInstanceId: text("workflow_instance_id").notNull(),
    startEventId: text("start_event_id").notNull(),
    subjectId: text("subject_id"),
    askedInEventId: text("asked_in_event_id"),
    waitsForPlace: integer("waits_for_place", { mode: "boolean" })
      .notNull()
      .default(false),
    startContext: text("start_context"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sourceConnections: text("source_connections").notNull(),
    ownAccountsRead: text("own_accounts_read").notNull().default("[]"),
    gotUntrustedFileText: integer("got_untrusted_file_text", {
      mode: "boolean",
    }).notNull(),
    mayHoldPrivateText: integer("may_hold_private_text", { mode: "boolean" })
      .notNull()
      .default(true),
    knowsPrivateText: integer("knows_private_text", { mode: "boolean" })
      .notNull()
      .default(true),
    recordIds: text("record_ids", { mode: "json" })
      .$type<readonly string[]>()
      .notNull()
      .default([]),
    notepad: text("notepad"),
    stepsDone: integer("steps_done").notNull(),
    workMillis: integer("work_millis").notNull().default(0),
    allowanceFromCostUsd: real("allowance_from_cost_usd").notNull().default(0),
    allowanceFromJobTurns: integer("allowance_from_job_turns")
      .notNull()
      .default(0),
    allowanceFromWorkMillis: integer("allowance_from_work_millis")
      .notNull()
      .default(0),
    asksToKeepGoing: integer("asks_to_keep_going", { mode: "boolean" })
      .notNull()
      .default(false),
    foundUrls: text("found_urls", { mode: "json" })
      .$type<readonly string[]>()
      .notNull()
      .default([]),
    pageUpdate: text("page_update", { mode: "json" }).$type<PageUpdate>(),
    wait: text("wait", { mode: "json" }).$type<JobWait>(),
    budgetWaitUntil: text("budget_wait_until"),
    runnerNumber: integer("runner_number").notNull().default(0),
    runnerDueAt: text("runner_due_at"),
    lastPartNumber: integer("last_part_number").notNull().default(0),
    startedAt: text("started_at").notNull(),
    endedAt: text("ended_at"),
    instanceDeletedAt: text("instance_deleted_at"),
    forgetId: text("forget_id"),
  },
  (table) => [
    index("background_jobs_status").on(table.status),
    index("background_jobs_subject").on(table.subjectId),
    check("background_jobs_origin_check", valueIn(table.origin, jobOrigins)),
    check("background_jobs_status_check", valueIn(table.status, jobStatuses)),
    check(
      "background_jobs_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const backgroundJobMessages = sqliteTable(
  "background_job_messages",
  {
    messageId: text("message_id").primaryKey(),
    jobId: text("job_id").notNull(),
    kind: text("kind", { enum: jobMessageKinds }).notNull(),
    text: text("text").notNull(),
    approvalsEventId: text("approvals_event_id"),
    trustLevel: text("trust_level", { enum: trustLevels }).notNull(),
    sendAt: text("send_at").notNull(),
    state: text("state", { enum: jobMessageStates }).notNull(),
    fileId: text("file_id"),
    receipt: text("receipt"),
    items: text("items", { mode: "json" }).$type<readonly JobMessageItem[]>(),
    itemsSent: integer("items_sent").notNull().default(0),
    answersTap: integer("answers_tap", { mode: "boolean" })
      .notNull()
      .default(false),
  },
  (table) => [
    index("background_job_messages_job").on(table.jobId),
    check(
      "background_job_messages_kind_check",
      valueIn(table.kind, jobMessageKinds)
    ),
    check(
      "background_job_messages_state_check",
      valueIn(table.state, jobMessageStates)
    ),
    check(
      "background_job_messages_trust_level_check",
      valueIn(table.trustLevel, trustLevels)
    ),
  ]
);

export const backgroundJobChanges = sqliteTable(
  "background_job_changes",
  {
    changeId: text("change_id").primaryKey(),
    jobId: text("job_id").notNull(),
    eventId: text("event_id").notNull(),
    receipt: text("receipt").notNull(),
    recordedAt: text("recorded_at").notNull(),
    toldIn: text("told_in"),
    shownAt: text("shown_at"),
  },
  (table) => [index("background_job_changes_job").on(table.jobId)]
);

export const backgroundJobPictures = sqliteTable(
  "background_job_pictures",
  {
    jobId: text("job_id").notNull(),
    pictureNumber: integer("picture_number").notNull(),
    takenInEventId: text("taken_in_event_id").notNull(),
    fileId: text("file_id").notNull(),
    url: text("url").notNull(),
    caption: text("caption").notNull(),
    holdsSiteText: integer("holds_site_text", { mode: "boolean" })
      .notNull()
      .default(true),
    isSent: integer("is_sent", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.pictureNumber] })]
);

export const backgroundJobForms = sqliteTable(
  "background_job_forms",
  {
    jobId: text("job_id").notNull(),
    formNumber: integer("form_number").notNull(),
    preparedInEventId: text("prepared_in_event_id").notNull(),
    report: text("report", { mode: "json" }).$type<FormReport>().notNull(),
    askedAt: text("asked_at"),
    sendStartedAt: text("send_started_at"),
    sendOutcome: text("send_outcome").$type<SendOutcomeName>(),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.formNumber] })]
);

export const backgroundJobFormCodes = sqliteTable(
  "background_job_form_codes",
  {
    jobId: text("job_id").notNull(),
    formNumber: integer("form_number").notNull(),
    host: text("host").notNull(),
    url: text("url").notNull(),
    until: text("until").notNull(),
    questions: integer("questions").notNull().default(1),
    enteredAt: text("entered_at"),
    endedAt: text("ended_at"),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.formNumber] })]
);

export const backgroundJobSteering = sqliteTable(
  "background_job_steering",
  {
    jobId: text("job_id").notNull(),
    eventId: text("event_id").notNull(),
    text: text("text").notNull(),
    receivedAt: text("received_at").notNull(),
    readInStep: integer("read_in_step"),
  },
  (table) => [primaryKey({ columns: [table.jobId, table.eventId] })]
);

export const backgroundJobParts = sqliteTable(
  "background_job_parts",
  {
    jobId: text("job_id").notNull(),
    partNumber: integer("part_number").notNull(),
    startedInStep: integer("started_in_step").notNull(),
    toolCallId: text("tool_call_id").notNull(),
    brief: text("brief").notNull(),
    status: text("status", { enum: partStatuses }).notNull(),
    result: text("result", { mode: "json" }).$type<PartResult>(),
    reportedInStep: integer("reported_in_step"),
    runnerDueAt: text("runner_due_at"),
  },
  (table) => [
    primaryKey({ columns: [table.jobId, table.partNumber] }),
    uniqueIndex("background_job_parts_call").on(
      table.jobId,
      table.startedInStep,
      table.toolCallId
    ),
    check(
      "background_job_parts_status_check",
      valueIn(table.status, partStatuses)
    ),
  ]
);
