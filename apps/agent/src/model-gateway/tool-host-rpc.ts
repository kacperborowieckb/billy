import type { ToolApprovalStatus } from "ai";
import { RpcTarget } from "cloudflare:workers";
import { Effect } from "effect";

import type { RunHostEffect } from "./ai-sdk-calls.ts";
import type { TypedCall } from "./call-runner.ts";
import type { ApprovalRequestedCall } from "./model-step.ts";
import { guardedForRemoteCaller } from "./remote-caller-guard.ts";
import { settledToolEffect, toolEffectOfSettled } from "./run-tool-effect.ts";
import type { SettledToolEffect } from "./run-tool-effect.ts";
import type { ReviewedCall } from "./tool-approval.ts";
import type {
  DecodedInput,
  NamedInput,
  OwnerAsked,
  StepEnd,
  ToolDeclaration,
  ToolHost,
} from "./tool-host.ts";

export interface ToolHostRpc {
  readonly declarations: () => PromiseLike<readonly ToolDeclaration[]>;
  readonly decodeInput: (call: NamedInput) => PromiseLike<DecodedInput>;
  readonly chooseInput: (
    call: NamedInput
  ) => PromiseLike<SettledToolEffect<unknown>>;
  readonly approvalStatusOf: (
    call: ReviewedCall
  ) => PromiseLike<ToolApprovalStatus>;
  readonly run: (call: TypedCall) => PromiseLike<SettledToolEffect<unknown>>;
  readonly askOwner: (call: ApprovalRequestedCall) => PromiseLike<OwnerAsked>;
  readonly endStep: () => PromiseLike<StepEnd>;
}

const asStoredJson = (output: unknown): unknown => {
  if (output === undefined) {
    return output;
  }
  const storedText = JSON.stringify(output);
  return JSON.parse(storedText);
};

export class ToolHostTarget extends RpcTarget implements ToolHostRpc {
  private readonly host: ToolHost;
  private readonly runPromise: RunHostEffect;

  constructor(host: ToolHost, runPromise: RunHostEffect) {
    super();
    this.host = guardedForRemoteCaller(host);
    this.runPromise = runPromise;
  }

  declarations() {
    return this.runPromise(this.host.declarations);
  }

  decodeInput(call: NamedInput) {
    return this.runPromise(this.host.decodeInput(call));
  }

  chooseInput(call: NamedInput) {
    return this.runPromise(settledToolEffect(this.host.chooseInput(call)));
  }

  approvalStatusOf(call: ReviewedCall) {
    return this.runPromise(this.host.approvalStatusOf(call));
  }

  run(call: TypedCall) {
    return this.runPromise(
      settledToolEffect(
        this.host.run(call).pipe(Effect.map((output) => asStoredJson(output)))
      )
    );
  }

  askOwner(call: ApprovalRequestedCall) {
    return this.runPromise(this.host.askOwner(call));
  }

  endStep() {
    return this.runPromise(this.host.endStep);
  }
}

export const toolHostTargetOf = (host: ToolHost) =>
  Effect.context<never>().pipe(
    Effect.map(
      (context) => new ToolHostTarget(host, Effect.runPromiseWith(context))
    )
  );

export const remoteToolHost = (target: ToolHostRpc): ToolHost => ({
  declarations: Effect.promise(() => Promise.resolve(target.declarations())),
  decodeInput: (call) =>
    Effect.promise(() => Promise.resolve(target.decodeInput(call))),
  chooseInput: (call) =>
    Effect.promise(() => Promise.resolve(target.chooseInput(call))).pipe(
      Effect.flatMap(toolEffectOfSettled)
    ),
  approvalStatusOf: (call) =>
    Effect.promise(() => Promise.resolve(target.approvalStatusOf(call))),
  run: (call) =>
    Effect.promise(() => Promise.resolve(target.run(call))).pipe(
      Effect.flatMap(toolEffectOfSettled)
    ),
  askOwner: (call) =>
    Effect.promise(() => Promise.resolve(target.askOwner(call))),
  endStep: Effect.promise(() => Promise.resolve(target.endStep())),
});
