import { Option, Schema } from "effect";

import { loggedToolNameOf } from "../mcp/mcp-logged-name.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import { meteredNameOf } from "../settings/settings-names.ts";
import { callClasses } from "./call-class.ts";
import type { CallClass } from "./call-class.ts";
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

export interface MeteredCall {
  readonly tool: string;
  readonly connection: string;
  readonly callClass: CallClass | undefined;
  readonly callCount?: number;
}

interface Call {
  readonly toolName: string;
  readonly input: unknown;
  readonly callClass: CallClass | undefined;
}

const decodeMcpTarget = Schema.decodeUnknownOption(
  Schema.Struct({ connection: Schema.String, tool: Schema.String })
);

export const meteredCallOf = ({
  toolName,
  input,
  callClass,
}: Call): MeteredCall => {
  const target =
    toolName === callMcpToolToolName ? decodeMcpTarget(input) : Option.none();
  return Option.match(target, {
    onNone: () => ({
      tool: loggedToolNameOf(meteredNameOf({ toolName, input })),
      connection: "",
      callClass,
    }),
    onSome: ({ connection, tool }) => ({
      tool: loggedToolNameOf(tool),
      connection: loggedToolNameOf(connection),
      callClass,
    }),
  });
};

const joinedNamesOf = (names: readonly string[]) =>
  [...new Set(names.filter((name) => name !== ""))].join(",");

const highestCallClassOf = (calls: readonly MeteredCall[]) =>
  callClasses.findLast((candidate) =>
    calls.some(({ callClass }) => callClass === candidate)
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
        callClass: approval.callClass ?? undefined,
      }),
      ...(approval.kind === "approval" ? { callCount: 1 } : {}),
    };
  }
  const calls = decidedActionsOf(approval, selectedChoice).map(
    ({ toolName, frozenInput, callClass }) =>
      meteredCallOf({ toolName, input: frozenInput, callClass })
  );
  return {
    tool: joinedNamesOf(calls.map(({ tool }) => tool)),
    connection: joinedNamesOf(calls.map(({ connection }) => connection)),
    callClass: highestCallClassOf(calls),
    ...(isBatch(approval) ? { callCount: calls.length } : {}),
  };
};
