import { and, eq, inArray, isNotNull, or } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import { actionsOfOffer, ProposalOfferSchema } from "../approval/proposal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  lookForWatchToolName,
  startWatchToolName,
} from "../trigger/trigger-values.ts";
import {
  callMcpToolToolName,
  disconnectMcpConnectionToolName,
} from "./mcp-tool-names.ts";

const connectionToolNames = [
  callMcpToolToolName,
  disconnectMcpConnectionToolName,
  lookForWatchToolName,
  startWatchToolName,
];

const ConnectionCallSchema = Schema.Struct({ connection: Schema.String });

const decodeConnectionCall = Schema.decodeUnknownOption(ConnectionCallSchema);

const decodeFrozenCall = Schema.decodeUnknownOption(
  Schema.fromJsonString(ConnectionCallSchema)
);

const decodeOffer = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProposalOfferSchema)
);

interface StoredApproval {
  readonly frozenInput: string | null;
  readonly proposal: string | null;
}

const connectionCallsOf = ({ frozenInput, proposal }: StoredApproval) => [
  decodeFrozenCall(frozenInput),
  ...Option.match(decodeOffer(proposal), {
    onNone: () => [],
    onSome: (offer) =>
      actionsOfOffer(offer)
        .filter(({ toolName }) =>
          connectionToolNames.some((name) => name === toolName)
        )
        .map((action) => decodeConnectionCall(action.frozenInput)),
  }),
];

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
