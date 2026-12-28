import type { AgentObservation, Exchange } from "../../eval/eval-contract.ts";

export interface RunObservation extends AgentObservation {
  readonly exchanges: readonly Exchange[];
  readonly forgottenJobCount: number;
}
