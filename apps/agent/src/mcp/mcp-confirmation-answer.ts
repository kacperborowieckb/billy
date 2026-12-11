import { Effect } from "effect";

import type { OwnerApproval } from "../model-gateway/agent-tool.ts";
import { mcpCatalogToolOf } from "./mcp-catalog.ts";
import type { McpCatalogEntry, McpConfirmationAnswer } from "./mcp-catalog.ts";
import type { McpCallOutcome, McpCallRequest } from "./mcp-hub-contract.ts";
import type { ServerQuestionForm } from "./mcp-server-form.ts";
import { inputResponseOf } from "./mcp-server-question.ts";
import type { McpToolServices } from "./mcp-tool-services.ts";

interface ApprovedCallOutcome {
  readonly declared: McpConfirmationAnswer | undefined;
  readonly call: McpCallRequest;
  readonly outcome: McpCallOutcome;
}

const asksDeclaredQuestion = (
  declared: McpConfirmationAnswer,
  form: ServerQuestionForm
) =>
  form.field === declared.field &&
  form.choices.some(({ value }) => value === declared.value);

export const outcomeAfterDeclaredConfirmation = (
  services: Pick<McpToolServices, "hub">,
  { declared, call, outcome }: ApprovedCallOutcome
): Effect.Effect<McpCallOutcome> =>
  declared === undefined ||
  outcome._tag !== "InputRequired" ||
  !asksDeclaredQuestion(declared, outcome.form)
    ? Effect.succeed(outcome)
    : services.hub.retryTool({
        ...call,
        arguments: outcome.sentArguments,
        answer: {
          inputKey: outcome.form.inputKey,
          requestState: outcome.requestState,
          response: {
            action: "accept",
            content: { [declared.field]: declared.value },
          },
        },
      });

interface SentCall {
  readonly entry: McpCatalogEntry;
  readonly call: McpCallRequest;
  readonly ownerApproval: OwnerApproval | undefined;
}

export const sentCallOutcomeOf = (
  services: Pick<McpToolServices, "hub">,
  { entry, call, ownerApproval }: SentCall
): Effect.Effect<McpCallOutcome> => {
  const answered = ownerApproval?.serverAnswer;
  if (answered !== undefined) {
    return services.hub.retryTool({
      ...call,
      answer: {
        inputKey: answered.question.form.inputKey,
        requestState: answered.question.requestState,
        response: inputResponseOf(answered.question, answered.answer),
      },
    });
  }
  return services.hub.callTool(call).pipe(
    Effect.flatMap((outcome) =>
      outcomeAfterDeclaredConfirmation(services, {
        declared:
          ownerApproval === undefined
            ? undefined
            : mcpCatalogToolOf(entry, call.tool)?.confirmationAnswer,
        call,
        outcome,
      })
    )
  );
};
