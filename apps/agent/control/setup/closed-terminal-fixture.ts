import { NodeRuntime } from "@effect/platform-node";
import { Console, Effect } from "effect";

import { withWorkDirectory } from "../work-directory.ts";
import { cleanUpWhenTerminalCloses } from "./clean-up-when-terminal-closes.ts";

cleanUpWhenTerminalCloses.pipe(
  Effect.andThen(
    withWorkDirectory("billy-closed-terminal-", (folder) =>
      Console.log(folder).pipe(
        Effect.andThen(Effect.sleep("1 minute")),
        Effect.onInterrupt(() =>
          Console.log("stopping").pipe(
            Effect.andThen(Effect.sleep("300 millis"))
          )
        )
      )
    )
  ),
  NodeRuntime.runMain
);
