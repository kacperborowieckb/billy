import { RpcTarget } from "cloudflare:workers";

import type { ScriptReadResult } from "../model-gateway/script-read.ts";
import type { ScriptReads } from "./script-runner.ts";

export class ScriptReadTarget extends RpcTarget {
  readonly #reads: ScriptReads;

  constructor(reads: ScriptReads) {
    super();
    this.#reads = reads;
  }

  call(tool: unknown, input: unknown): Promise<ScriptReadResult> {
    return typeof tool === "string"
      ? this.#reads.call(tool, input)
      : Promise.resolve({ status: "refused", reason: "not_in_turn" });
  }
}

export const scriptReadTargetOf = (reads: ScriptReads) =>
  new ScriptReadTarget(reads);
