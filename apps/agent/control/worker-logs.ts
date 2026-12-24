import { Console, Effect } from "effect";

import type { InspectableHarness } from "./local-worker.ts";

type WorkerLog = ReturnType<InspectableHarness["getLogs"]>[number];

const workerLogLine = ({ timestamp, level, message }: WorkerLog) =>
  `  ${new Date(timestamp).toISOString()} ${level}: ${message}`;

const renderWorkerLogs = (logs: readonly WorkerLog[]) =>
  [`Worker logs (${logs.length}):`, ...logs.map(workerLogLine)].join("\n");

export const printWorkerLogsAtEnd = (harness: InspectableHarness) =>
  Effect.addFinalizer(() =>
    Effect.sync(() => harness.getLogs()).pipe(
      Effect.flatMap((logs) => Console.log(renderWorkerLogs(logs)))
    )
  );
