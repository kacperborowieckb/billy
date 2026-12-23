import { Option } from "effect";

import type { ResultSources } from "../approval/result-sources.ts";
import { sourcesOfWorkLogOutput } from "./work-log-output.ts";
import { readWorkLogToolName, workLogToolName } from "./work-log-values.ts";

const workLogResultSourcesOf = (toolName: string): ResultSources => ({
  toolName,
  sourcesOf: (_input, output) =>
    Option.match(sourcesOfWorkLogOutput(output), {
      onNone: () => [],
      onSome: ({ sourceConnections }) => sourceConnections,
    }),
  ownAccountsOf: (_input, output) =>
    Option.match(sourcesOfWorkLogOutput(output), {
      onNone: () => [],
      onSome: ({ ownAccountsRead }) => ownAccountsRead,
    }),
});

export const workLogResultSources: readonly ResultSources[] = [
  workLogResultSourcesOf(workLogToolName),
  workLogResultSourcesOf(readWorkLogToolName),
];
