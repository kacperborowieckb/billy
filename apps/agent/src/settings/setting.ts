import type { JSONValue } from "ai";
import { Cause, Effect, Option } from "effect";

import type { DecidingArguments } from "../approval/deciding-values.ts";
import type { RunOfOwnerValues } from "../approval/tool-gate.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { TargetLabel } from "../receipt/target-label.ts";

export interface SettingServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly undos: ChangeUndos["Service"];
  readonly eventId: string;
}

export interface SettingTarget {
  readonly label: TargetLabel;
  readonly approvalSummary: string;
  readonly actionSummary?: string;
  readonly work: (call: WorkCall) => Effect.Effect<JSONValue, ToolFailed>;
}

export interface Setting {
  readonly reads: boolean;
  readonly undoable: boolean;
  readonly decidingValues: Effect.Effect<DecidingArguments, unknown>;
  readonly fixKey?: string;
  readonly ownerValuesNeeded?: (
    run: RunOfOwnerValues
  ) => Effect.Effect<DecidingArguments, unknown>;
  readonly target: Effect.Effect<SettingTarget, ToolFailed>;
}

export const failingWith =
  (messageOf: (cause: Cause.Cause<unknown>) => string) =>
  <Output, Failure>(
    work: Effect.Effect<Output, Failure>
  ): Effect.Effect<Output, ToolFailed> =>
    work.pipe(
      Effect.catchCause((cause) =>
        Effect.fail(
          Cause.findErrorOption(cause).pipe(
            Option.filter((error) => error instanceof ToolFailed),
            Option.getOrElse(
              () => new ToolFailed({ message: messageOf(cause) })
            )
          )
        )
      )
    );
