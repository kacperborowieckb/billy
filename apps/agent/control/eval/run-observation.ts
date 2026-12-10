import type { AgentObservation } from "../../eval/eval-contract.ts";

export interface RunObservation extends AgentObservation {
  readonly forgottenJobCount: number;
}
