import type { JSONSchema7, ToolApprovalStatus } from "ai";
import { Context, Effect } from "effect";
import type { Scope } from "effect";

import { toolNotInTurnReason } from "./call-runner.ts";
import type { TypedCall } from "./call-runner.ts";
import type { ReviewedCall } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";

export interface ToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JSONSchema7;
  readonly execution: "run" | "ends_loop" | "blocked";
  readonly choosesInput: boolean;
}

export interface NamedInput {
  readonly toolName: string;
  readonly input: unknown;
}

export type DecodedInput =
  | { readonly success: true; readonly value: unknown }
  | { readonly success: false; readonly error: string };

export interface StepEnd {
  readonly stopsTurn: boolean;
}

export interface ToolHost {
  readonly declarations: Effect.Effect<readonly ToolDeclaration[]>;
  readonly decodeInput: (call: NamedInput) => Effect.Effect<DecodedInput>;
  readonly chooseInput: (
    call: NamedInput
  ) => Effect.Effect<unknown, ToolFailed>;
  readonly approvalStatusOf: (
    call: ReviewedCall
  ) => Effect.Effect<ToolApprovalStatus>;
  readonly run: (call: TypedCall) => Effect.Effect<unknown, ToolFailed>;
  readonly endStep: Effect.Effect<StepEnd>;
}

export const noToolHost: ToolHost = {
  declarations: Effect.succeed([]),
  decodeInput: ({ input }) => Effect.succeed({ success: true, value: input }),
  chooseInput: ({ input }) => Effect.succeed(input),
  approvalStatusOf: () => Effect.succeed("not-applicable"),
  run: () => Effect.fail(new ToolFailed({ message: toolNotInTurnReason })),
  endStep: Effect.succeed({ stopsTurn: false }),
};

export const ToolPlacement = Context.Reference<
  (host: ToolHost) => Effect.Effect<ToolHost, never, Scope.Scope>
>("ToolPlacement", { defaultValue: () => Effect.succeed });
