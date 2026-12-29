import type { CallClass, OwnerTap } from "../src/approval/call-class.ts";
import type { ApprovalMode, GateDecision } from "../src/approval/tool-gate.ts";
import type { AgentTool } from "../src/model-gateway/agent-tool.ts";
import { operationOfInput } from "../src/model-gateway/tool-of-call.ts";
import type { UndoInverse } from "../src/receipt/undo-inverse.ts";

export const gateTurns = ["owner", "untrusted"] as const;

export const gateModes: readonly ApprovalMode[] = [
  "AskOwner",
  "Propose",
  "Unavailable",
];

export const gateWords = ["with owner words", "with no owner words"] as const;

export type GateCell =
  `${(typeof gateTurns)[number]} ${ApprovalMode} ${(typeof gateWords)[number]}`;

export type GateCells = Readonly<Record<GateCell, GateDecision["_tag"]>>;

export const cellsOf = (
  decisionOf: (
    turn: (typeof gateTurns)[number],
    mode: ApprovalMode,
    words: (typeof gateWords)[number]
  ) => GateDecision["_tag"]
): GateCells =>
  Object.fromEntries(
    gateTurns.flatMap((turn) =>
      gateModes.flatMap((mode) =>
        gateWords.map((words) => [
          `${turn} ${mode} ${words}`,
          decisionOf(turn, mode, words),
        ])
      )
    )
  ) as GateCells;

export interface OperationCall {
  readonly input: Readonly<Record<string, unknown>> & { readonly op: string };
  readonly callClass: CallClass;
  readonly ownerTap?: OwnerTap;
  readonly reversal?: UndoInverse["_tag"];
  readonly storesInverseWithoutDeclaringIt?: boolean;
  readonly gate: GateCells;
}

export interface OperationTable {
  readonly tool: string;
  readonly goneToolNames: readonly string[];
  readonly opsOfRuns: Readonly<Record<string, readonly string[]>>;
  readonly calls: readonly OperationCall[];
}

export const takesCall = (tool: AgentTool, input: unknown) =>
  tool.joined === undefined ||
  operationOfInput(tool.joined, input) !== undefined;

export const checksOwnerWords = cellsOf((_turn, mode, words) => {
  if (words === "with owner words") {
    return "CheckOwnerWords";
  }
  return mode === "Unavailable" ? "Deny" : "AskOwner";
});
