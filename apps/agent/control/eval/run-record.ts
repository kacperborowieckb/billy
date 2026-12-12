import type {
  AgentObservation,
  Exchange,
  ObservedMcpCall,
  ObservedScriptRead,
  ObservedToolCall,
} from "../../eval/eval-contract.ts";
import type { OwnerLabel } from "./owner-label.ts";

export interface OwnerRecord {
  readonly exchanges: readonly Exchange[];
  readonly toolCalls: readonly ObservedToolCall[];
  readonly scriptReads: readonly ObservedScriptRead[];
  readonly mcpCalls: readonly ObservedMcpCall[];
}

export type RunRecord = Readonly<Record<OwnerLabel, OwnerRecord>>;

export const ownerRecordOf = (
  exchanges: readonly Exchange[],
  { toolCalls, scriptReads, mcpCalls }: AgentObservation
): OwnerRecord => ({ exchanges, toolCalls, scriptReads, mcpCalls });
