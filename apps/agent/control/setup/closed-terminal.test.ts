import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

const fixture = fileURLToPath(
  new URL("closed-terminal-fixture.ts", import.meta.url)
);

it("removes the private folder when the terminal closes and signals two times", async () => {
  const child = spawn(process.execPath, [fixture], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [output] = (await once(child.stdout, "data")) as [Buffer];
  const folder = output.toString().trim();
  expect(existsSync(folder)).toBe(true);

  child.kill("SIGHUP");
  await once(child.stdout, "data");
  child.kill("SIGHUP");
  await once(child, "exit");

  expect(existsSync(folder)).toBe(false);
});
