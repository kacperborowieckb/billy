import { scriptReadTargetOf } from "./script-read-target.ts";
import type { ScriptSandbox } from "./script-runner.ts";
import { sourceSnapshotOf } from "./source-snapshot.ts";

export const scriptSandboxOf = (loader: WorkerLoader): ScriptSandbox => ({
  loader,
  sourceSnapshotOf,
  readTargetOf: scriptReadTargetOf,
});
