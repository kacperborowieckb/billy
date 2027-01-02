import { sql } from "drizzle-orm";
import type { AnyColumn, SQLWrapper } from "drizzle-orm";

import { turnTraces } from "../personal-agent/storage-schema.ts";
import { feedbackRows } from "./feedback-schema.ts";

export const isAttachedToFeedback = (
  eventId: SQLWrapper,
  recordedAt: SQLWrapper
) =>
  sql<number>`EXISTS (SELECT 1 FROM ${feedbackRows}, json_each(${feedbackRows.eventIds}) AS attached WHERE attached.value = ${eventId} AND ${recordedAt} <= ${feedbackRows.sentAt})`;

const sentRow = (name: string) =>
  sql`json_extract(sent.record, ${`$.request.conversationRows.${name}`})`;

export const wasSentInAttachedRun = (rowSequence: AnyColumn) =>
  sql<number>`EXISTS (SELECT 1 FROM ${turnTraces} AS sent WHERE ${isAttachedToFeedback(sql`sent.event_id`, sql`sent.recorded_at`)} AND (${rowSequence} = ${sentRow("summarySequence")} OR ${rowSequence} BETWEEN ${sentRow("firstSequence")} AND ${sentRow("lastSequence")}))`;
