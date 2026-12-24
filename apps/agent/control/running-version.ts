import { Data, Effect, Schema } from "effect";

import { RunningVersionSchema } from "../src/edge/operator-contract.ts";
import type { RunningVersion } from "../src/edge/operator-contract.ts";
import { operatorGet } from "./operator-request.ts";

export class RunningVersionNotRead extends Data.TaggedError(
  "RunningVersionNotRead"
)<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give its running version (${this.status}): ${this.detail}`;
  }
}

export const readRunningVersion = Effect.fnUntraced(
  function* readRunningVersion({
    workerUrl,
    token,
  }: {
    readonly workerUrl: string;
    readonly token: string;
  }) {
    const response = yield* operatorGet({
      workerUrl,
      path: "/operator/running-version",
      token,
      query: {},
    });
    const body = yield* Effect.promise(() => response.text());
    if (response.status !== 200) {
      return yield* new RunningVersionNotRead({
        status: response.status,
        detail: body,
      });
    }
    return Schema.decodeUnknownSync(
      Schema.fromJsonString(RunningVersionSchema)
    )(body);
  }
);

export const renderRunningVersion = ({ commit }: RunningVersion) =>
  commit === null
    ? "Running commit: unknown. The deploy did not set DEPLOYED_COMMIT."
    : `Running commit: ${commit}`;
