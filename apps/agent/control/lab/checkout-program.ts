import nodePath from "node:path";

import { agentRoot } from "../workspace.ts";

const loaders = [
  nodePath.join(agentRoot, "control", "load-sql-as-text.ts"),
  nodePath.join(import.meta.dirname, "load-without-worker-runtime.ts"),
];

export const checkoutProgramFlags = loaders.flatMap((loader) => [
  "--import",
  loader,
]);
