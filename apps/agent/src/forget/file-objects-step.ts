import { sql } from "drizzle-orm";
import { Effect } from "effect";

import type { FileObjects } from "../file/file-objects.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { ForgetStep } from "./forget-steps.ts";

export const fileObjectsStepName = "delete the stored files";

export const fileObjectsStep = (
  database: AgentStorage["Service"]["database"],
  objects: FileObjects["Service"]
): ForgetStep => ({
  name: fileObjectsStepName,
  isNeededFor: ({ fileIds, pageFileIds }) =>
    fileIds.length + pageFileIds.length > 0,
  run: Effect.fnUntraced(function* deleteForgottenFiles(forgetId: string) {
    const forgotten = yield* database.all<{ fileId: string }>(
      sql`SELECT file.value AS fileId FROM journal_entries AS j, json_each(j.record, '$.fileIds') AS file
        WHERE j.kind = 'Forgotten' AND json_extract(j.record, '$.forgetId') = ${forgetId}`
    );
    yield* Effect.forEach(
      forgotten,
      ({ fileId }) => objects.deleteEveryVersion(fileId),
      { discard: true }
    );
  }),
});
