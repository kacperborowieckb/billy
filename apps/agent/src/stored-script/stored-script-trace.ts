import { Effect } from "effect";

import type { FrozenSources } from "../code-mode/script-sources.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import { recordIdsOf } from "../trigger/condition-check.ts";
import { serviceReadOf } from "../trigger/trigger-read.ts";
import type { StoredScriptRunFailure } from "./stored-script-text.ts";
import type { StoredScript } from "./stored-scripts.ts";

export interface TracedIntent {
  readonly callId: string;
  readonly tool: string;
  readonly outcome: string;
  readonly pendingApprovalId: string | null;
}

export interface TracedRun {
  readonly script: StoredScript;
  readonly eventId: string;
  readonly frozen: FrozenSources | undefined;
  readonly intents: readonly TracedIntent[];
  readonly failure: StoredScriptRunFailure | undefined;
}

export const recordRunTrace = Effect.fnUntraced(function* recordRunTrace({
  script,
  eventId,
  frozen,
  intents,
  failure,
}: TracedRun) {
  const redactor = yield* Redactor;
  const read = serviceReadOf(script.read);
  yield* (yield* TurnTraces).record({
    eventId,
    task: "stored_script_run",
    result:
      failure === undefined ? "stored_script_ran" : "stored_script_failed",
    storedScriptId: script.storedScriptId,
    version: script.version,
    script: redactor.redact(script.script),
    ...(read === undefined ? {} : { read: `${read.connection} ${read.tool}` }),
    rowIds: frozen === undefined ? [] : recordIdsOf(frozen),
    inputHash: frozen?.snapshotHash ?? null,
    intents,
    failureKind: failure ?? null,
  });
});
