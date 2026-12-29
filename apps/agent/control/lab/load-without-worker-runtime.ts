import { registerHooks } from "node:module";

const workerRuntimeModule = "cloudflare:workers";

const emptyClasses = [
  "DurableObject",
  "RpcTarget",
  "WorkerEntrypoint",
  "WorkflowEntrypoint",
]
  .map((name) => `export class ${name} {}`)
  .join("\n");

registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier === workerRuntimeModule
      ? { url: workerRuntimeModule, shortCircuit: true }
      : nextResolve(specifier, context),
  load: (url, context, nextLoad) =>
    url === workerRuntimeModule
      ? {
          format: "module",
          shortCircuit: true,
          source: `${emptyClasses}\nexport const env = {};\nexport const exports = {};`,
        }
      : nextLoad(url, context),
});
