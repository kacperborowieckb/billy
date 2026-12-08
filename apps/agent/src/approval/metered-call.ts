import { Option, Schema } from "effect";

import { loggedToolNameOf } from "../mcp/mcp-logged-name.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import {
  holdsStoredActions,
  isBatch,
  runsAction,
  selectedChoiceOf,
} from "./pending-approval.ts";
import type {
  PendingApproval,
  StoredActionsApproval,
} from "./pending-approval.ts";
import { actionsOfOffer } from "./proposal.ts";
import { riskClasses } from "./risk-class.ts";
import type { RiskClass } from "./risk-class.ts";

export interface MeteredCall {
  readonly tool: string;
  readonly connection: string;
  readonly riskClass: RiskClass | undefined;
  readonly callCount?: number;
}

interface Call {
  readonly toolName: string;
  readonly input: unknown;
  readonly riskClass: RiskClass | undefined;
}

const decodeMcpTarget = Schema.decodeUnknownOption(
  Schema.Struct({ connection: Schema.String, tool: Schema.String })
);

export const meteredCallOf = ({
  toolName,
  input,
  riskClass,
}: Call): MeteredCall => {
  const target =
    toolName === callMcpToolToolName ? decodeMcpTarget(input) : Option.none();
  return Option.match(target, {
    onNone: () => ({
      tool: loggedToolNameOf(toolName),
      connection: "",
      riskClass,
    }),
    onSome: ({ connection, tool }) => ({
      tool: loggedToolNameOf(tool),
      connection: loggedToolNameOf(connection),
      riskClass,
    }),
  });
};

const joinedNamesOf = (names: readonly string[]) =>
  [...new Set(names.filter((name) => name !== ""))].join(",");

const highestRiskClassOf = (calls: readonly MeteredCall[]) =>
  riskClasses.findLast((candidate) =>
    calls.some(({ riskClass }) => riskClass === candidate)
  );

const decidedActionsOf = (
  approval: StoredActionsApproval,
  selectedChoice: number | undefined
) => {
  const { proposal } = approval;
  const selected = (
    selectedChoiceOf({
      proposal,
      selectedChoice: selectedChoice ?? null,
    })?.actions ?? []
  ).filter((_, actionIndex) => runsAction(approval, actionIndex));
  return selected.length === 0 ? actionsOfOffer(proposal) : selected;
};

export const meteredCallOfApproval = (
  approval: PendingApproval,
  selectedChoice?: number
): MeteredCall => {
  if (!holdsStoredActions(approval)) {
    return {
      ...meteredCallOf({
        toolName: approval.toolName,
        input: approval.frozenInput,
        riskClass: approval.riskClass ?? undefined,
      }),
      ...(approval.kind === "approval" ? { callCount: 1 } : {}),
    };
  }
  const calls = decidedActionsOf(approval, selectedChoice).map(
    ({ toolName, frozenInput, riskClass }) =>
      meteredCallOf({ toolName, input: frozenInput, riskClass })
  );
  return {
    tool: joinedNamesOf(calls.map(({ tool }) => tool)),
    connection: joinedNamesOf(calls.map(({ connection }) => connection)),
    riskClass: highestRiskClassOf(calls),
    ...(isBatch(approval) ? { callCount: calls.length } : {}),
  };
};
