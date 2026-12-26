import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import type { ReminderCheckMode } from "./worker-main.ts";

export interface RequestOptions {
  readonly messages: readonly string[];
  readonly contains: string | undefined;
  readonly waitForLaterMessage: boolean;
  readonly burst?: boolean;
  readonly mcp?: boolean;
  readonly mcpReworded?: boolean;
  readonly approve?: boolean;
  readonly choice?: string | undefined;
  readonly afterPress?: readonly string[];
  readonly pairPhone?: boolean;
  readonly pairPhonePage?: string | undefined;
  readonly openPage?: boolean;
  readonly openPageOut?: string | undefined;
  readonly share?: boolean;
  readonly sayAboutPage?: readonly string[];
  readonly expireApprovals?: boolean;
  readonly reminderCheck?: ReminderCheckMode | undefined;
  readonly remoteBrowser?: boolean;
  readonly anthropicKey?: boolean;
  readonly costLimit?: string | undefined;
  readonly failures?: boolean;
  readonly traces?: boolean;
  readonly modelRequest?: boolean;
  readonly forward?: string | undefined;
  readonly forwardFirst?: boolean;
  readonly replyToPreviousReply?: boolean;
  readonly reviewAnswers?: readonly ReviewAnswer[];
  readonly logValues?: readonly string[];
  readonly inputTokens?: number | undefined;
  readonly historyTokens?: number | undefined;
  readonly historyTokensAfter?: number;
  readonly summaryTokens?: number | undefined;
  readonly metrics?: boolean;
  readonly workerLogs?: boolean;
}
