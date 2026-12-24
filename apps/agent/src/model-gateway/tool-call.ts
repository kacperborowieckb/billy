import type { FocusOutcome } from "../approval/follow-up-focus.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type {
  ServerAnswer,
  ServerQuestion,
} from "../mcp/mcp-server-question.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { NestedCalls } from "./call-runner.ts";
import type { ScriptReadSink } from "./script-read.ts";

export interface QuestionTurn {
  readonly turnEventId: string;
  readonly trustLevel: TrustLevel;
}

export interface AnsweredServerQuestion {
  readonly question: ServerQuestion;
  readonly answer: ServerAnswer;
}

export interface OwnerApproval {
  readonly pendingApprovalId?: string | undefined;
  readonly expectedFingerprint: string | undefined;
  readonly ownerSummary?: string | undefined;
  readonly contentFingerprint?: string | undefined;
  readonly shownInCodeCard?: boolean;
  readonly questionTurn: QuestionTurn;
  readonly recordIds: readonly string[];
  readonly serverAnswer?: AnsweredServerQuestion | undefined;
}

export interface ApprovedCall extends OwnerApproval {
  readonly toolCallId: string;
}

export interface ToolCall {
  readonly followUpFocus?: FocusOutcome;
  readonly toolCallId: string;
  readonly modelStepKey: number;
  readonly markedUntrusted: boolean;
  readonly ownerWords?: string;
  readonly boundedRead: boolean;
  readonly ownAccountRead: boolean;
  readonly ownerApproval: OwnerApproval | undefined;
  readonly granted?: true;
  readonly nestedCalls?: NestedCalls;
  readonly scriptRead?: ScriptReadSink;
  readonly turnTrust?: TurnTrust;
}
