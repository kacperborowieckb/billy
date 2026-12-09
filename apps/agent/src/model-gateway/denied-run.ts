import type { CallClass } from "../approval/call-class.ts";
import type { DenyCode } from "../tracing/friction-values.ts";

export interface DeniedRun {
  readonly toolCallId: string;
  readonly input: unknown;
  readonly callClass: CallClass;
  readonly code: DenyCode;
}
