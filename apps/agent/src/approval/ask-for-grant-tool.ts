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
import { encodeGrantBounds } from "./grant-bound.ts";
import { RequestedBoundSchema } from "./grant-request.ts";
import { grantsToolName } from "./grants-tool-names.ts";
import type { GrantOp } from "./grants-tool-names.ts";
import type { Grants } from "./grants.ts";

const AskForGrantInput = Schema.Struct({
  op: Schema.Literal("ask" satisfies GrantOp),
  connection: Schema.String.pipe(
    Schema.annotate({ description: "The id of the connected service." })
  ),
  tool: Schema.String.pipe(
    Schema.annotate({
      description: "The name of its tool, for example create_event.",
    })
  ),
  bounds: Schema.Record(Schema.String, RequestedBoundSchema).pipe(
    Schema.annotate({
      description:
        'One entry for each argument that the Owner limited, by the argument name of the tool: { values: [...] } for exact values (a title, a guest email); { minimum, maximum } for a number range; { name } for a calendar, database, or page by its name, as the Owner wrote it; { days: ["Mon", ...], from: "HH:MM", to: "HH:MM" } or { daysAhead } for the time. A call with a value for an argument that you leave out asks the Owner.',
    })
  ),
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
      name: grantsToolName,
      description:
        '{connection, tool, bounds}: ask the Owner to allow one kind of change without a tap, inside limits that they named, for example "always let Billy add yoga to Personal on Tuesdays 17:00-21:00". Code finds each limit in the words of the Owner in this request. When the result says that a value is not in their words, ask them to say it exactly.',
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
