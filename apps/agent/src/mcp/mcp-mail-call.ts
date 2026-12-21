import { Clock, Effect, Option, Predicate } from "effect";

import type { OwnerApproval } from "../model-gateway/tool-call.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import { savedOnlyFromCardReason } from "./mcp-mail-kinds.ts";
import { mcpMailCardOf } from "./mcp-mail-offer.ts";
import { readMailDraft } from "./mcp-mail-read.ts";
import { mcpCallClass } from "./mcp-tool-services.ts";
import type { McpCallInput, McpToolServices } from "./mcp-tool-services.ts";

export const mailWithoutCardReason =
  "A mail leaves only when the Owner taps Send on the card that shows it. This call did not run, and nothing was sent.";

export const mailAsProposalActionReason =
  "A mail cannot be an action of make_proposal. Call the tool that sends the mail directly. Nothing is sent: code makes a card with the exact recipients and the full text, and the Owner can tap Send, Save as draft, or No.";

export const changedDraftReason =
  "The draft changed after the card, or code could not read it again";

export const unknownMailQuestionReason =
  "The mail service asked a question that code does not know";

export const mailActionRefusalOf = (
  services: Pick<McpToolServices, "catalog">,
  call: McpCallInput
) => {
  const card = mcpMailCardOf(services, call);
  if (card === undefined) {
    return;
  }
  return card._tag === "OnlyFromCard"
    ? savedOnlyFromCardReason
    : mailAsProposalActionReason;
};

export const nothingSentFailure = (reason: string) =>
  new ToolFailed({
    message: `${reason}. The call did not run, and nothing was sent.`,
    reasonForOwner: reason,
  });

interface CardCall {
  readonly eventId: string;
  readonly call: McpCallInput;
  readonly ownerApproval: OwnerApproval | undefined;
}

export const checkMailCall = Effect.fnUntraced(function* checkMailCall(
  services: McpToolServices,
  { eventId, call, ownerApproval }: CardCall
) {
  const card = mcpMailCardOf(services, call);
  if (card === undefined) {
    return;
  }
  if (ownerApproval?.shownInCodeCard !== true) {
    return yield* new ToolFailed({ message: mailWithoutCardReason });
  }
  const draftId = call.arguments?.["draftId"];
  if (card._tag !== "Compose" || !Predicate.isString(draftId)) {
    return;
  }
  const draft = yield* readMailDraft(
    {
      services,
      eventId,
      deadlineMillis:
        (yield* Clock.currentTimeMillis) +
        services.behavior.mcpApprovalReadTimeoutMillis,
    },
    call.connection,
    { readTool: card.readDraftTool, draftId }
  );
  if (
    !Option.exists(
      draft,
      ({ fingerprint }) => fingerprint === ownerApproval.contentFingerprint
    )
  ) {
    return yield* nothingSentFailure(changedDraftReason);
  }
});

export const needsConfirmedResult = (
  services: McpToolServices,
  call: McpCallInput,
  ownerApproval: OwnerApproval | undefined
) =>
  mcpMailCardOf(services, call) !== undefined ||
  (ownerApproval === undefined && mcpCallClass(services, call) === "Undoable");
