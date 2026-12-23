import { expect, vi } from "vitest";

import type {
  WakeReason,
  WakeSubjectKind,
} from "../src/wake-reason/wake-reason-values.ts";
import { rowsOf } from "./forget-test-agent.ts";

interface WakeReasonRow extends Record<string, SqlStorageValue> {
  event_id: string;
  subject_kind: WakeSubjectKind;
  subject_id: string;
  reason: WakeReason;
  woke_at: string;
}

export const wakeReasonRowsOf = (ownerId: string) =>
  rowsOf<WakeReasonRow>(ownerId, "SELECT * FROM wake_reasons ORDER BY rowid");

export const wakeReasonsOf = async (ownerId: string, kind: WakeSubjectKind) => {
  const rows = await wakeReasonRowsOf(ownerId);
  return rows
    .filter(({ subject_kind }) => subject_kind === kind)
    .map(({ reason }) => reason);
};

export const expectWakeReasons = (
  ownerId: string,
  kind: WakeSubjectKind,
  reasons: readonly WakeReason[]
) =>
  vi.waitFor(
    async () => expect(await wakeReasonsOf(ownerId, kind)).toEqual(reasons),
    { timeout: 10_000 }
  );
