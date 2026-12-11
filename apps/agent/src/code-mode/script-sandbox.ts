import { scriptReadTargetOf } from "./script-read-target.ts";
import type { ScriptSandbox } from "./script-runner.ts";
import { sourceSnapshotBindingOf } from "./source-snapshot.ts";

export const scriptSandboxOf = (
  loader: WorkerLoader,
  exports: Cloudflare.Exports
): ScriptSandbox => ({
  loader,
  sourceSnapshotOf: sourceSnapshotBindingOf(exports),
  readTargetOf: scriptReadTargetOf,
});
