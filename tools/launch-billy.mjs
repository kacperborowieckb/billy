import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("../", import.meta.url));

const agentRoot = nodePath.join(repository, "apps", "agent");

const commands = {
  delete:
    "Delete Billy from your Cloudflare account with all its resources. Add --name <name> when it does not have the name billy.",
};

const usage = [
  "Usage: ./billy <command>",
  "",
  ...Object.entries(commands).map(([name, text]) => `  ${name}  ${text}`),
].join("\n");

const versionParts = (version) =>
  version.replace(/^\D*/u, "").split(".").map(Number);

export const isVersionAtLeast = (version, lowest) => {
  const parts = versionParts(version);
  const lowestParts = versionParts(lowest);
  const different = lowestParts.findIndex(
    (part, index) => part !== parts[index]
  );
  return different === -1 || parts[different] > lowestParts[different];
};

const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const lowestNodeVersion = () =>
  JSON.parse(readFileSync(nodePath.join(repository, "package.json"), "utf-8"))
    .engines.node;

const checkNode = () => {
  const lowest = lowestNodeVersion();
  if (!isVersionAtLeast(process.versions.node, lowest)) {
    stop(
      `Billy needs Node.js ${lowest.replace(/^\D*/u, "")} or later, and this is ${process.versions.node}. Get a newer one at https://nodejs.org/en/download and run the command again.`
    );
  }
};

const runPnpm = (args) =>
  spawnSync("pnpm", args, {
    cwd: repository,
    encoding: "utf-8",
    env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: "0" },
    maxBuffer: 64 * 1024 * 1024,
  });

const checkPnpm = () => {
  if (runPnpm(["--version"]).status !== 0) {
    stop(
      "Billy needs pnpm. Install it with npm install --global pnpm and run the command again."
    );
  }
};

const installAgentPackages = () => {
  console.log("Checking the packages that Billy needs...");
  const { status, stdout, stderr } = runPnpm([
    "install",
    "--frozen-lockfile",
    "--filter",
    "@repo/agent...",
  ]);
  if (status !== 0) {
    stop(
      `${stdout}${stderr}\nThe packages were not installed. Check the network and run the command again.`
    );
  }
};

const runControl = (args) =>
  spawnSync(
    process.execPath,
    ["--import", "./control/load-sql-as-text.ts", "control/main.ts", ...args],
    { cwd: agentRoot, stdio: "inherit" }
  ).status ?? 1;

const launch = (args) => {
  const [command] = args;
  if (command === undefined || !Object.hasOwn(commands, command)) {
    stop(usage);
  }
  checkNode();
  checkPnpm();
  installAgentPackages();
  process.exitCode = runControl(args);
};

if (process.argv[1] === import.meta.filename) {
  launch(process.argv.slice(2));
}
