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

const parseGateDecision = (output) => {
  try {
    return JSON.parse(output.trim().split("\n").at(-1));
  } catch {
    return null;
  }
};

const describeGateDecision = ({ step, reason, details }) =>
  [step, reason, details && JSON.stringify(details)]
    .filter(Boolean)
    .join(" - ");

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
  const decision = parseGateDecision(gate.stdout);
  assert.ok(
    decision,
    `Not merged: the gate tool printed no decision for #${pr} and exited with ${gate.status}`
  );
  process.stdout.write(
    `Gate decision for #${pr}: ${describeGateDecision(decision)}\n`
  );
  assert.equal(
    decision.step,
    "ready-to-merge",
    `Not merged: the gate tool did not print ready-to-merge for #${pr}`
  );
  assert.equal(
    gate.status,
    0,
    `Not merged: the gate tool exited with ${gate.status} for #${pr}`
  );
  return decision;
};

const codeRabbitLogin = "coderabbitai";

const isFinishedReview = (check) =>
  check.conclusion === "success" && check.output.title === "Finished";

const isReviewNotDone = (check) =>
  ["skipped", "neutral"].includes(check.conclusion);

const describeChecks = (checks) =>
  checks
    .map((check) => `${check.conclusion ?? check.status} ${check.output.title}`)
    .join(", ");

const readCodeRabbitChecks = (commit) =>
  JSON.parse(
    readGitHub([
      "api",
      `repos/{owner}/{repo}/commits/${commit}/check-runs?check_name=CodeRabbit`,
      "--jq",
      ".check_runs",
    ])
  ).filter((check) => check.app.slug === codeRabbitLogin);

const countOpenCodeRabbitThreads = (pr) =>
  Number(
    readGitHub([
      "api",
      "graphql",
      "-F",
      `number=${pr}`,
      "-f",
      "query=query($owner: String!, $repo: String!, $number: Int!) { repository(owner: $owner, name: $repo) { pullRequest(number: $number) { reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { author { login } } } } } } } }",
      "-F",
      "owner={owner}",
      "-F",
      "repo={repo}",
      "--jq",
      `[.data.repository.pullRequest.reviewThreads.nodes[] | select((.isResolved | not) and .comments.nodes[0].author.login == "${codeRabbitLogin}")] | length`,
    ])
  );

const requireCodeRabbitSettled = (pr, commit) => {
  const checks = readCodeRabbitChecks(commit);
  assert.ok(
    checks.every((check) => check.status === "completed"),
    `Not merged: CodeRabbit is still reviewing ${commit} (${describeChecks(checks)}). Wait for it to finish.`
  );
  if (checks.every(isReviewNotDone)) {
    process.stdout.write(
      `CodeRabbit did not review ${commit} (${describeChecks(checks) || "no check"}). The agent review is the review gate.\n`
    );
    return;
  }
  assert.ok(
    checks.every(isFinishedReview),
    `Not merged: CodeRabbit ended on ${commit} as ${describeChecks(checks)}. Hand the PR to the repository owner.`
  );
  const openThreads = countOpenCodeRabbitThreads(pr);
  assert.equal(
    openThreads,
    0,
    `Not merged: #${pr} has ${openThreads} open CodeRabbit threads. Fix or answer each one and resolve it.`
  );
};

const readArguments = () => {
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
  return { pr, risk };
};

const merge = () => {
  const { pr, risk } = readArguments();
  requireGateFilesFromMain();
  const headCommit = readHeadCommit(pr);
  const {
    command: [program, ...mergeArguments],
  } = requireReadyToMerge(pr, risk);
  if (risk !== "low") {
    requireCodeRabbitSettled(pr, headCommit);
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
};

try {
  merge();
} catch (error) {
  if (!(error instanceof assert.AssertionError)) {
    throw error;
  }
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
