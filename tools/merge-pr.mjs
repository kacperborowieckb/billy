import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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

const readPullRequest = (pr, fields) =>
  JSON.parse(readGitHub(["pr", "view", pr, "--json", fields]));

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

const encodeBranchPath = (branch) =>
  branch.split("/").map(encodeURIComponent).join("/");

const readRemoteBranchCommit = (branch) =>
  readGitHub([
    "api",
    `repos/{owner}/{repo}/git/ref/heads/${encodeBranchPath(branch)}`,
    "--jq",
    ".object.sha",
  ]);

const requireBranchSafeToDelete = (pr, branch, mergedHead) => {
  assert.equal(
    readPullRequest(pr, "state").state,
    "MERGED",
    `#${pr} is not merged yet`
  );
  assert.equal(
    readRemoteBranchCommit(branch),
    mergedHead,
    `${branch} no longer points to the merged head`
  );
};

const deleteRemoteBranch = (pr, branch, mergedHead) => {
  try {
    requireBranchSafeToDelete(pr, branch, mergedHead);
    execFileSync(
      "gh",
      [
        "api",
        "--method",
        "DELETE",
        `repos/{owner}/{repo}/git/refs/heads/${encodeBranchPath(branch)}`,
      ],
      { cwd: repository, stdio: "ignore" }
    );
    process.stdout.write(`Deleted remote branch ${branch}\n`);
  } catch (error) {
    process.stdout.write(
      `Remote branch ${branch} was not deleted: ${error.message.split("\n")[0]}\n`
    );
  }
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
const {
  headRefOid: headCommit,
  headRefName: headBranch,
  isCrossRepository,
} = readPullRequest(pr, "headRefOid,headRefName,isCrossRepository");
const {
  command: [program, ...mergeArguments],
} = requireReadyToMerge(pr, risk);
if (risk !== "low") {
  requireFinishedReview(headCommit);
}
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
process.stdout.write(
  `Merge command finished for #${pr} at head ${headCommit}\n`
);
if (!isCrossRepository) {
  deleteRemoteBranch(pr, headBranch, headCommit);
}
