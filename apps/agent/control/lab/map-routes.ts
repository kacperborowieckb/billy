import { execFile } from "node:child_process";
import nodePath from "node:path";
import { promisify } from "node:util";

import { Schema } from "effect";
import { experimental_readRawConfig } from "wrangler";

import {
  routeOf,
  supportsToolReferences,
} from "../../src/model-gateway/model-routes.ts";
import { modelTasks } from "../../src/personal-agent/storage-values.ts";
import { webSearchOff } from "../../src/web-search/web-search.ts";
import { configuredModelRoutes } from "../model-routes-config.ts";
import { agentRoot, wranglerConfigPath } from "../workspace.ts";
import type { LabRoutes } from "./lab-route.ts";
import { MapSettingsJson } from "./map-settings.ts";

const runProgram = promisify(execFile);

const maxMapBytes = 64 * 1024 * 1024;

const programArguments = [
  "--import",
  nodePath.join(agentRoot, "control", "load-sql-as-text.ts"),
  "--import",
  nodePath.join(import.meta.dirname, "load-without-worker-runtime.ts"),
  nodePath.join(import.meta.dirname, "print-map.ts"),
];

const settingsOfCheckout = () => {
  const routes = configuredModelRoutes();
  const { vars } = experimental_readRawConfig({
    config: wranglerConfigPath,
  }).rawConfig;
  return Schema.encodeSync(MapSettingsJson)({
    webSearchIsOn: vars?.["WEB_SEARCH_PROVIDER"] !== webSearchOff,
    tasksWithToolReferences: modelTasks.filter((task) =>
      supportsToolReferences(routeOf(routes, task))
    ),
  });
};

const errorTextOf = (error: unknown) =>
  error instanceof Error && "stderr" in error && error.stderr !== ""
    ? String(error.stderr)
    : String(error);

export const mapRoutes: LabRoutes = {
  "GET /api/map": async () => {
    try {
      const { stdout } = await runProgram(
        process.execPath,
        [...programArguments, settingsOfCheckout()],
        { maxBuffer: maxMapBytes }
      );
      return { status: 200, json: stdout };
    } catch (error) {
      return {
        status: 500,
        json: JSON.stringify({
          error: `The code of this checkout gave no Map: ${errorTextOf(error)}`,
        }),
      };
    }
  },
};
