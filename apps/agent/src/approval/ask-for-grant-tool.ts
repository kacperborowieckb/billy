import { Effect, Option, Schema } from "effect";

import { requestedGrantOf } from "../mcp/mcp-grant-request.ts";
import type {
  GrantRequestServices,
  RequestedGrant,
} from "../mcp/mcp-grant-request.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import { ownerWordsOfBurst } from "../personal-agent/burst.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { askForGrantToolName } from "./ask-for-grant-tool-name.ts";
import { encodeGrantBounds } from "./grant-bound.ts";
import { RequestedBoundSchema } from "./grant-request.ts";
import type { Grants } from "./grants.ts";
import { listGrantsToolName } from "./list-grants-tool-name.ts";

const AskForGrantInput = Schema.Struct({
  connection: Schema.String,
  tool: Schema.String,
  bounds: Schema.Record(Schema.String, RequestedBoundSchema),
});

type AskForGrantCall = typeof AskForGrantInput.Type;

export interface AskForGrantToolServices extends RecordedToolServices {
  readonly grants: Grants["Service"];
  readonly mcp: GrantRequestServices;
  readonly burst: Option.Option<Burst>;
}

export const grantNeedsOwnerWordsMessage =
  "Code makes this card only from words that the Owner wrote in a message of this request, and this request has none. Nothing is allowed. Tell the Owner to ask for it in their own words.";

export const grantNotStoredMessage =
  "The permission was not stored. Tell the Owner that nothing new is allowed.";

const allowLineOf = ({ service, tool, offer }: RequestedGrant) =>
  `Allow without asking: ${service} ${tool} for ${offer.words}`;

const cardDetails =
  "Billy then does this with no tap in every run: in chat, watches, jobs, and schedules. Each call outside these limits still asks. You can revoke it in Allowed without asking.";

const storedGrant = Effect.fnUntraced(function* storedGrant(
  grants: Grants["Service"],
  target: RequestedGrant,
  { ownerApproval }: WorkCall
) {
  const pendingApprovalId = ownerApproval?.pendingApprovalId;
  if (pendingApprovalId === undefined) {
    return yield* new ToolFailed({ message: grantNotStoredMessage });
  }
  yield* grants.store({
    eventId: ownerApproval?.questionTurn.turnEventId ?? pendingApprovalId,
    pendingApprovalId,
    offer: target.offer,
    catalogId: target.catalogId,
    tool: target.tool,
  });
  return {
    allowed: allowLineOf(target),
    next: "Say in one short line that this is allowed now.",
  };
});

export const askForGrantTool = ({
  grants,
  mcp,
  burst,
  eventId,
  progress,
  redactor,
}: AskForGrantToolServices): AgentTool => {
  const resolve = (call: AskForGrantCall) => {
    const ownerWords = Option.flatMap(burst, (messages) =>
      Option.fromNullishOr(ownerWordsOfBurst(messages))
    );
    return Option.isNone(ownerWords)
      ? Effect.fail(new ToolFailed({ message: grantNeedsOwnerWordsMessage }))
      : requestedGrantOf(mcp, { eventId, ownerWords: ownerWords.value }, call);
  };
  return recordedTool<
    AskForGrantCall,
    { allowed: string; next: string },
    unknown,
    RequestedGrant
  >(
    { eventId, progress, redactor },
    {
      name: askForGrantToolName,
      ability: {
        group: "Permissions",
        hint: "Ask for a lasting permission for one kind of change, when the Owner asks in their own words to always allow it.",
      },
      description: `Ask the Owner to allow one kind of change in a connected service without a tap, inside limits that the Owner named, for example "always let Billy add yoga to Personal on Tuesdays 17:00-21:00". Call it only when the Owner asks for such a standing permission in their own words. Code finds each limit in the words that the Owner wrote in this request and shows a card with the limits in plain words. Only the Owner's tap stores it, so never say that it is allowed before the tap.
- connection: the id of the connected service. tool: the name of its tool, for example create_event.
- bounds: one entry for each argument that the Owner limited, by the argument name of the tool: { values: [...] } for exact values (a title, a guest email); { minimum, maximum } for a number range; { name } for a calendar, database, or page by its name, as the Owner wrote it; { days: ["Mon", ...], from: "HH:MM", to: "HH:MM" } or { daysAhead } for the time.
- Leave out an argument that the Owner did not limit: then a call allows no value for it (for example no guests), and a call with a value asks.
- When the result says a value is not in the Owner's words, ask the Owner to say it exactly. You cannot widen a permission in any other way. ${listGrantsToolName} lists what is allowed.`,
      inputSchema: AskForGrantInput,
      callClass: "AlwaysAsk",
      decidingValues: () => Effect.succeed([]),
      change: () => changing("new permission"),
      resolve,
      approvalSummary: allowLineOf,
      targetState: ({ offer }) => ({
        kind: offer.kind,
        bounds: encodeGrantBounds(offer.bounds),
      }),
      codeCardOf: (call) =>
        resolve(call).pipe(
          Effect.map((target) =>
            Option.some({
              line: allowLineOf(target),
              details: cardDetails,
              answerLabels: { approve: "Allow", reject: "No" },
            })
          )
        ),
      runsOutsideTransaction: true,
      failureMessage: grantNotStoredMessage,
      work: (target, call) => storedGrant(grants, target, call),
    }
  );
};
