import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createContext, runInContext } from "node:vm";

interface SandboxInput {
  readonly code: string;
  readonly data: unknown;
  readonly timeoutMs: number;
}

const apiSource = stripTypeScriptTypes(
  readFileSync(new URL("snapshot-api.ts", import.meta.url), "utf-8")
)
  .replaceAll(/^export type .*$/gmu, "")
  .replace("export const createSnapshotApi", "const createSnapshotApi")
  .replaceAll(/^export /gmu, "");

const input: SandboxInput = JSON.parse(readFileSync(0, "utf-8"));

const errorText = (error: unknown) => {
  if (error !== null && typeof error === "object" && "message" in error) {
    const name = "name" in error ? String(error.name) : "Error";
    return `${name}: ${String(error.message)}`;
  }
  return String(error);
};

const reply = (outcome: unknown) => {
  process.stdout.write(JSON.stringify(outcome));
};

const run = async () => {
  const logs: string[] = [];
  const context = createContext(
    { __dataJson: JSON.stringify(input.data) },
    { codeGeneration: { strings: false, wasm: false } }
  );
  runInContext(
    `${apiSource}
const __logs = [];
const console = { log: (...parts) => __logs.push(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" ")) };
console.error = console.log; console.warn = console.log; console.info = console.log;
globalThis.console = console;
globalThis.__logs = __logs;
globalThis.api = createSnapshotApi(JSON.parse(__dataJson));
delete globalThis.__dataJson;`,
    context
  );
  const body = stripTypeScriptTypes(input.code);
  const promise = runInContext(
    `${body}
;(async () => { if (typeof run !== "function") { throw new Error("The script must declare async function run(api)."); } return JSON.stringify(await run(api)); })()`,
    context,
    { timeout: input.timeoutMs }
  );
  try {
    const result = JSON.parse((await promise) ?? "null");
    logs.push(...context.__logs);
    reply({ ok: true, result, logs });
  } catch (error) {
    logs.push(...context.__logs);
    reply({
      ok: false,
      error: errorText(error),
      logs,
    });
  }
};

try {
  await run();
} catch (error) {
  reply({ ok: false, error: String(error), logs: [] });
}
