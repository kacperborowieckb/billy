import type { InputApprovalSummary } from "../approval/approval-summary.ts";
import type { CallClass, InputCallClass } from "../approval/call-class.ts";
import type { DecidingDeclaration } from "../approval/deciding-values.ts";
import type { InputTargetFingerprint } from "../approval/target-fingerprint.ts";
import type { AgentTools } from "./agent-tool.ts";

type ToolApprovalShape<Input> =
  | {
      readonly callClass: "Read" | "AlwaysAsk";
      readonly callClassOfInput?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetFingerprint?: undefined;
      readonly approvalExpiryMillis?: undefined;
      readonly offeredActionTools?: undefined;
    }
  | {
      readonly callClass: "AlwaysAsk";
      readonly offeredActionTools: AgentTools;
      readonly callClassOfInput?: undefined;
      readonly approvalSummary?: undefined;
      readonly actionSummary?: undefined;
      readonly targetFingerprint?: undefined;
      readonly approvalExpiryMillis?: undefined;
    }
  | {
      readonly callClass: CallClass;
      readonly offeredActionTools?: undefined;
      readonly callClassOfInput?: InputCallClass<Input> | undefined;
      readonly approvalSummary: InputApprovalSummary<Input>;
      readonly actionSummary?: InputApprovalSummary<Input>;
      readonly targetFingerprint?: InputTargetFingerprint<Input>;
      readonly approvalExpiryMillis?: number;
    };

export type ToolApproval<Input> = ToolApprovalShape<Input> &
  DecidingDeclaration<Input, InputCallClass<Input>>;
