import { sql } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";

import { turnTraces } from "../personal-agent/storage-schema.ts";
import { feedbackRows } from "./feedback-schema.ts";

const attachedEventIds = sql`(SELECT attached.value FROM ${feedbackRows}, json_each(${feedbackRows.eventIds}) AS attached)`;

export const isAttachedToFeedback = (
  eventId: AnyColumn,
  recordedAt: AnyColumn
) =>
  sql<number>`EXISTS (SELECT 1 FROM ${feedbackRows}, json_each(${feedbackRows.eventIds}) AS attached WHERE attached.value = ${eventId} AND ${recordedAt} <= ${feedbackRows.sentAt})`;

export const hasForgottenRun = sql`EXISTS (SELECT 1 FROM json_each(feedback.event_ids) AS attached WHERE NOT EXISTS (SELECT 1 FROM turn_traces WHERE turn_traces.event_id = attached.value))`;

const sentRow = (name: string) =>
  sql`json_extract(sent.record, ${`$.request.conversationRows.${name}`})`;

export const wasSentInAttachedRun = (rowSequence: AnyColumn) =>
  sql<number>`EXISTS (SELECT 1 FROM ${turnTraces} AS sent WHERE sent.event_id IN ${attachedEventIds} AND (${rowSequence} = ${sentRow("summarySequence")} OR ${rowSequence} BETWEEN ${sentRow("firstSequence")} AND ${sentRow("lastSequence")}))`;
