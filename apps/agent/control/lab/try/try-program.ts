import { fork } from "node:child_process";
import nodePath from "node:path";

import type { TriedRun } from "../../../src/lab/try-schema.ts";
import { readyMessage, stopMessage } from "../../../src/lab/try-work.ts";
import type { TryWork } from "../../../src/lab/try-work.ts";
import { checkoutProgramFlags } from "../checkout-program.ts";

interface TryListener {
  readonly onRun: (run: TriedRun) => void;
  readonly onEnd: (problem: string | null) => void;
}

export const startTryProgram = (
  work: TryWork,
  { onRun, onEnd }: TryListener
) => {
  const program = fork(nodePath.join(import.meta.dirname, "run-try.ts"), {
    execArgv: checkoutProgramFlags,
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  const errors: string[] = [];
  program.stderr?.on("data", (text) => errors.push(String(text)));
  let hasWork = false;
  let isStoppedBeforeWork = false;
  program.on("message", (message) => {
    if (message !== readyMessage) {
      onRun(message as TriedRun);
    } else if (!isStoppedBeforeWork) {
      hasWork = true;
      program.send(work);
    }
  });
  program.once("error", (error) => errors.push(String(error)));
  program.once("close", (code) => {
    onEnd(
      code === 0 || isStoppedBeforeWork
        ? null
        : `The program of the try ended too early: ${errors.join("")}`
    );
  });
  return {
    stop: () => {
      if (!hasWork) {
        isStoppedBeforeWork = true;
        program.kill();
      } else if (program.connected) {
        program.send(stopMessage);
      }
    },
  };
};
