import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const gateTool = "kcd-skills@1.7.0";
const risks = ["low", "medium", "high"];
const usage = `Usage: node tools/merge-pr.mjs <pr-number> --risk <${risks.join("|")}>`;
const repository = fileURLToPath(new URL("../", import.meta.url));
const gateFiles = ["tools/merge-pr.mjs", ".github/ship-pr.json"];

const read = (program, args) =>
  execFileSync(program, args, { cwd: repository, encoding: "utf-8" }).trim();

const readGit = (args) => read("git", args);

const readGitHub = (args) => read("gh", args);

const requireGateFilesFromMain = () => {
  readGit(["fetch", "--quiet", "origin", "main"]);
  for (const file of gateFiles) {
    assert.equal(
      readGit(["hash-object", file]),
      readGit(["rev-parse", `FETCH_HEAD:${file}`]),
      `Not merged: ${file} differs from main. Run the script from a checkout of the current main.`
    );
  }
};

const readHeadCommit = (pr) =>
  readGitHub(["pr", "view", pr, "--json", "headRefOid", "--jq", ".headRefOid"]);

const requireHeadContainsMain = (pr, commit) => {
  const commitsBehind = Number(
    readGitHub([
      "api",
      `repos/{owner}/{repo}/compare/main...${commit}`,
      "--jq",
      ".behind_by",
    ])
  );
  assert.equal(
    commitsBehind,
    0,
    `Not merged: #${pr} is ${commitsBehind} commits behind main, so Verify did not test the merge result. Rebase the branch onto main, push, and wait for Verify.`
  );
};

const takeMergeLock = () => {
  const lock = nodePath.resolve(
    repository,
    readGit(["rev-parse", "--git-common-dir"]),
    "merge-pr.lock"
  );
  try {
    mkdirSync(lock);
  } catch (error) {
    assert.notEqual(
      error.code,
      "EEXIST",
      `Not merged: another run of this script holds ${lock}. Run the script again when it finishes. Remove the folder only when no run is active.`
    );
    throw error;
  }
  return () => rmSync(lock, { recursive: true });
};

const requireReadyToMerge = (pr, risk) => {
  const gate = spawnSync(
    "npx",
    ["--yes", gateTool, "autopilot", "ship-pr", pr, "--risk", risk, "--json"],
    {
      cwd: repository,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  assert.ifError(gate.error);
  assert.equal(gate.status, 0, `Not merged: the gate tool did not pass #${pr}`);
  const decision = JSON.parse(gate.stdout.trim().split("\n").at(-1));
  process.stdout.write(`Gate decision for #${pr}: ${decision.step}\n`);
  assert.equal(
    decision.step,
    "ready-to-merge",
    `Not merged: the gate tool did not print ready-to-merge for #${pr}`
  );
  return decision;
};

const isFinishedReview = (check) =>
  check.conclusion === "success" && check.output.title === "Finished";

const describeChecks = (checks) =>
  checks
    .map((check) => `${check.conclusion} ${check.output.title}`)
    .join(", ") || "no check";

const requireFinishedReview = (commit) => {
  const checks = JSON.parse(
    readGitHub([
      "api",
      `repos/{owner}/{repo}/commits/${commit}/check-runs?check_name=CodeRabbit`,
      "--jq",
      ".check_runs",
    ])
  ).filter((check) => check.app.slug === "coderabbitai");
  assert.ok(
    checks.length > 0 && checks.every(isFinishedReview),
    `Not merged: CodeRabbit did not finish on ${commit} (${describeChecks(checks)}). Comment "@coderabbitai review" on the PR and wait, or hand the PR to the repository owner.`
  );
};

const {
  positionals: [pr, ...extraArguments],
  values: { risk },
} = parseArgs({
  allowPositionals: true,
  options: { risk: { type: "string" } },
});
assert.ok(
  /^\d+$/u.test(pr) && extraArguments.length === 0 && risks.includes(risk),
  usage
);

requireGateFilesFromMain();
const headCommit = readHeadCommit(pr);
const {
  command: [program, ...mergeArguments],
} = requireReadyToMerge(pr, risk);
if (risk !== "low") {
  requireFinishedReview(headCommit);
}
const releaseMergeLock = takeMergeLock();
try {
  requireHeadContainsMain(pr, headCommit);
  execFileSync(
    program,
    [
      ...mergeArguments.filter((argument) => argument !== "--delete-branch"),
      "--delete-branch=false",
      "--match-head-commit",
      headCommit,
    ],
    { cwd: repository, stdio: "inherit" }
  );
} finally {
  releaseMergeLock();
}
process.stdout.write(
  `Merge command finished for #${pr} at head ${headCommit}\n`
);
