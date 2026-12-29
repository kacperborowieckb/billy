import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import { actionsOfOffer, ProposalOfferSchema } from "../approval/proposal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { callKeyOf, sentCallOf } from "../run-tools/call-names.ts";
import type { NamedCall } from "../run-tools/call-names.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
} from "../trigger/trigger-values.ts";
import {
  connectionsOperationKey,
  connectionsToolName,
} from "./connections-tool-names.ts";
import { callMcpToolToolName } from "./mcp-tool-names.ts";

const connectionToolNames = [
  callMcpToolToolName,
  connectionsToolName,
  lookForWatchToolName,
  startWatchToolName,
];

const connectionCallKeys: ReadonlySet<string> = new Set([
  callMcpToolToolName,
  connectionsOperationKey("disconnect"),
  lookForWatchToolName,
  startWatchToolName,
]);

const decodeConnectionCall = Schema.decodeUnknownOption(
  Schema.Struct({ connection: Schema.String })
);

const decodeOffer = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProposalOfferSchema)
);

interface StoredApproval {
  readonly toolName: string | null;
  readonly frozenInput: string | null;
  readonly proposal: string | null;
}

const callsOf = ({
  toolName,
  frozenInput,
  proposal,
}: StoredApproval): readonly NamedCall[] => [
  ...(toolName === null || frozenInput === null
    ? []
    : [sentCallOf({ name: toolName, input: frozenInput })]),
  ...Option.match(decodeOffer(proposal), {
    onNone: () => [],
    onSome: (offer) =>
      actionsOfOffer(offer).map((action) => ({
        toolName: action.toolName,
        input: action.frozenInput,
      })),
  }),
];

const connectionCallsOf = (approval: StoredApproval) =>
  callsOf(approval)
    .filter((call) => connectionCallKeys.has(callKeyOf(call)))
    .map(({ input }) => decodeConnectionCall(input));

const namesConnection = (approval: StoredApproval, catalogId: string) =>
  connectionCallsOf(approval).some((call) =>
    Option.exists(call, ({ connection }) => connection === catalogId)
  );

export const makeApprovalsOfConnectionDue = Effect.fnUntraced(
  function* makeApprovalsOfConnectionDue(catalogId: string) {
    const { database } = yield* AgentStorage;
    const now = DateTime.formatIso(yield* DateTime.now);
    const open = yield* database
      .select({
        pendingApprovalId: pendingApprovals.pendingApprovalId,
        toolName: pendingApprovals.toolName,
        frozenInput: pendingApprovals.frozenInput,
        proposal: pendingApprovals.proposal,
      })
      .from(pendingApprovals)
      .where(
        and(
          eq(pendingApprovals.state, "pending"),
          or(
            inArray(pendingApprovals.toolName, connectionToolNames),
            isNotNull(pendingApprovals.proposal)
          )
        )
      );
    for (const approval of open) {
      if (namesConnection(approval, catalogId)) {
        yield* database
          .update(pendingApprovals)
          .set({ expiresAt: now })
          .where(
            and(
              eq(
                pendingApprovals.pendingApprovalId,
                approval.pendingApprovalId
              ),
              eq(pendingApprovals.state, "pending")
            )
          );
      }
    }
  }
);
