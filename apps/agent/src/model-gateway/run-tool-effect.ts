import { Effect } from "effect";

import { ToolFailed, unexpectedToolFailureMessage } from "./tool-failed.ts";

export type RunToolEffect = <Output>(
  effect: Effect.Effect<Output, ToolFailed>
) => Promise<Output>;

export type SettledToolEffect<Output> =
  | { readonly _tag: "Succeeded"; readonly value: Output }
  | { readonly _tag: "Failed"; readonly message: string };

export const settledToolEffect = <Output>(
  effect: Effect.Effect<Output, ToolFailed>
): Effect.Effect<SettledToolEffect<Output>> =>
  effect.pipe(
    Effect.map((value) => ({ _tag: "Succeeded", value }) as const),
    Effect.catchTag("ToolFailed", (failure) =>
      Effect.succeed({ _tag: "Failed", message: failure.message } as const)
    ),
    Effect.catchCause(() =>
      Effect.succeed({
        _tag: "Failed",
        message: unexpectedToolFailureMessage,
      } as const)
    )
  );

export const toolEffectOfSettled = <Output>(
  settled: SettledToolEffect<Output>
): Effect.Effect<Output, ToolFailed> =>
  settled._tag === "Succeeded"
    ? Effect.succeed(settled.value)
    : Effect.fail(new ToolFailed({ message: settled.message }));

export const runToolEffect =
  (
    runPromise: <Output>(effect: Effect.Effect<Output>) => Promise<Output>
  ): RunToolEffect =>
  async (effect) => {
    const settled = await runPromise(settledToolEffect(effect));
    if (settled._tag === "Failed") {
      throw new Error(settled.message);
    }
    return settled.value;
  };
