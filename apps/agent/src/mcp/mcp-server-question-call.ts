import { DateTime, Duration, Effect } from "effect";

import type { CallClass } from "../approval/call-class.ts";
import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { QuestionTurn } from "../model-gateway/agent-tool.ts";
import type { OwnerApproval } from "../model-gateway/tool-call.ts";
import { mcpApprovalSummaryOf } from "./mcp-approval-summary.ts";
import type { McpCallOutput } from "./mcp-call-output.ts";
import type { McpCatalogEntry } from "./mcp-catalog.ts";
import type { McpCallOutcome } from "./mcp-hub-contract.ts";
import {
  fitsOneMessage,
  serverChoiceLabelOf,
  shownServerQuestionOf,
  shownServiceNameOf,
} from "./mcp-server-question-text.ts";
import { maxServerQuestionRounds } from "./mcp-server-question.ts";
import type { ServerQuestion } from "./mcp-server-question.ts";
import { callMcpToolToolName } from "./mcp-tool-names.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

type InputRequiredOutcome = Extract<
  McpCallOutcome,
  { readonly _tag: "InputRequired" }
>;

export const sideSessionQuestionNotice =
  "The service asks the Owner to confirm this call, and this run cannot ask the Owner, so the call was not made. Tell the Owner that it needs their answer in a chat with Billy.";

export const tooManyServerQuestionsReason = `The service asked more than ${maxServerQuestionRounds} times about this call, so code stopped and the call was not made`;

export const serverQuestionSecretReason =
  "This call holds a secret of the Operator, so the question of the service cannot wait for the Owner, and the call was not made";

export const serverQuestionNotice = (
  serviceName: string,
  tool: string,
  pendingApprovalId: string
) =>
  `${serviceName} asks the Owner to confirm ${tool}. This call did not run. It waits for the Owner's answer to the service, id ${pendingApprovalId}. The Owner gets the question of the service with buttons with your reply. Tell the Owner what waits for their answer, and never say that it is done. If the service later reports that the Owner denied it, do not try the action again with another write tool.`;

export const maxServerQuestionSummaryLength = 1500;

export const unsupportedInputReason =
  "The service asked for input that Billy cannot show yet, so the call was not made";

const refusal = (message: string) => Effect.fail(new ToolFailed({ message }));

export interface AskedCall {
  readonly entry: McpCatalogEntry;
  readonly tool: string;
  readonly toolCallId: string;
  readonly outcome: InputRequiredOutcome;
  readonly expectedFingerprint: string;
  readonly ownerApproval: OwnerApproval | undefined;
  readonly callClass: CallClass;
  readonly questionTurn: QuestionTurn;
  readonly round: number;
}

const questionSummaryOf = (
  services: McpToolServices,
  { entry, tool, outcome }: Pick<AskedCall, "entry" | "tool" | "outcome">
) => {
  const summary = services.redactor.redact(
    mcpApprovalSummaryOf(entry, tool, outcome.sentArguments)
  );
  return summary.length <= maxServerQuestionSummaryLength
    ? summary
    : `${shownServiceNameOf(entry.displayName)}: ${serverChoiceLabelOf(tool)}`;
};

const serverQuestionOf = ({
  entry,
  tool,
  outcome,
  round,
}: Pick<
  AskedCall,
  "entry" | "tool" | "outcome" | "round"
>): ServerQuestion => ({
  catalogId: entry.catalogId,
  tool,
  serviceName: entry.displayName,
  form: outcome.form,
  ...(outcome.requestState === undefined
    ? {}
    : { requestState: outcome.requestState }),
  sentArguments: outcome.sentArguments,
  round,
});

export const askOwner = Effect.fnUntraced(function* askOwner(
  services: McpToolServices,
  asked: AskedCall
) {
  const { entry, tool } = asked;
  const ownerSummary = asked.ownerApproval?.ownerSummary;
  if (asked.round > maxServerQuestionRounds) {
    return yield* refusal(tooManyServerQuestionsReason);
  }
  if (holdsOperatorSecret(services.redactor, asked.outcome.sentArguments)) {
    return yield* refusal(serverQuestionSecretReason);
  }
  const serverQuestion = serverQuestionOf(asked);
  if (!fitsOneMessage(shownServerQuestionOf(serverQuestion))) {
    return yield* refusal(unsupportedInputReason);
  }
  const now = yield* DateTime.now;
  const draft = yield* services.draftServerQuestion({
    turnEventId: asked.questionTurn.turnEventId,
    toolCallId: asked.toolCallId,
    toolName: callMcpToolToolName,
    frozenInput: {
      connection: entry.catalogId,
      tool,
      arguments: asked.outcome.sentArguments,
    },
    summary: questionSummaryOf(services, asked),
    expectedFingerprint: asked.expectedFingerprint,
    ...(ownerSummary === undefined ? {} : { ownerSummary }),
    callClass: asked.callClass,
    trustLevel: asked.questionTurn.trustLevel,
    expiresAt: DateTime.addDuration(
      now,
      Duration.millis(services.behavior.pendingApprovalExpiryMillis)
    ),
    serverQuestion,
  });
  return {
    connection: entry.displayName,
    tool,
    status: "asks_owner",
    notice: serverQuestionNotice(
      entry.displayName,
      tool,
      draft.pendingApprovalId
    ),
    pendingApprovalId: draft.pendingApprovalId,
  } satisfies McpCallOutput;
});
