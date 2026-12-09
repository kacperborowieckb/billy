import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import type { SnapshotData } from "./snapshot-api.ts";

export type SandboxOutcome =
  | {
      readonly ok: true;
      readonly result: unknown;
      readonly logs: readonly string[];
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly logs: readonly string[];
    };

const childPath = fileURLToPath(new URL("sandbox-child.ts", import.meta.url));
const folder = import.meta.dirname;

const scriptTimeoutMs = 5000;
const processTimeoutMs = 10_000;
const outputLimitBytes = 200_000;

const failure = (error: string): SandboxOutcome => ({
  ok: false,
  error,
  logs: [],
});

export const runInSandbox = (code: string, data: SnapshotData) =>
  // oxlint-disable-next-line promise/avoid-new
  new Promise<SandboxOutcome>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${folder}`,
        "--max-old-space-size=128",
        "--disable-warning=ExperimentalWarning",
        childPath,
      ],
      { stdio: ["pipe", "pipe", "pipe"], env: {} }
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, processTimeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
      if (stdout.length > outputLimitBytes) {
        child.kill("SIGKILL");
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      if (signal !== null) {
        resolve(failure(`Sandbox stopped (${signal}): time or output limit.`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as SandboxOutcome);
      } catch {
        resolve(
          failure(
            `Sandbox exited with code ${exitCode}: ${stderr.slice(0, 2000)}`
          )
        );
      }
    });
    child.stdin.end(JSON.stringify({ code, data, timeoutMs: scriptTimeoutMs }));
  });
