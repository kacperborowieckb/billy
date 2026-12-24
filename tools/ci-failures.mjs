import { execFileSync } from "node:child_process";
import { parseArgs, stripVTControlCharacters } from "node:util";

const usage = "Usage: node tools/ci-failures.mjs [pr-number]";
const tailLength = 40;
const escapedColorCode = /\^\[\[[0-9;]*m/gu;
const timestamp = /^﻿?\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/u;
const failedTestsStart = /Failed Tests \d+/u;
const failedTestsEnd = /^\s*Test Files /u;

const readGitHub = (args) =>
  execFileSync("gh", args, {
    encoding: "utf-8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

const headCommitOf = (pr) =>
  readGitHub([
    "pr",
    "view",
    ...(pr ? [pr] : []),
    "--json",
    "headRefOid",
    "--jq",
    ".headRefOid",
  ]).trim();

const failedJobsOf = ({ databaseId }) =>
  JSON.parse(
    readGitHub(["run", "view", String(databaseId), "--json", "jobs"])
  ).jobs.filter(({ conclusion }) => conclusion === "failure");

const runsWithFailedJobsOf = (commit) =>
  JSON.parse(
    readGitHub([
      "run",
      "list",
      "--commit",
      commit,
      "--json",
      "databaseId,workflowName,conclusion,url",
    ])
  )
    .filter(({ conclusion }) => conclusion !== "success")
    .map((run) => ({ ...run, failedJobs: failedJobsOf(run) }))
    .filter(({ failedJobs }) => failedJobs.length > 0);

const cleanLine = (line) =>
  stripVTControlCharacters(line)
    .replaceAll(escapedColorCode, "")
    .replace(timestamp, "");

const errorStart = "##[error]";
const stepStart = "##[group]Run ";

const linesOfFailedStep = (lines) => {
  const lastError = lines.findLastIndex((line) => line.startsWith(errorStart));
  const step = lastError === -1 ? lines : lines.slice(0, lastError + 1);
  const start = step.findLastIndex((line) => line.startsWith(stepStart));
  return start === -1 ? step : step.slice(start);
};

const linesOfFailedJob = ({ databaseId }) =>
  linesOfFailedStep(
    readGitHub([
      "api",
      "--allow-escape-sequences",
      `repos/{owner}/{repo}/actions/jobs/${databaseId}/logs`,
    ])
      .trimEnd()
      .split("\n")
      .map(cleanLine)
  );

const failedTestsOf = (lines) => {
  const start = lines.findIndex((line) => failedTestsStart.test(line));
  if (start === -1) {
    return;
  }
  const end = lines.findIndex(
    (line, position) => position > start && failedTestsEnd.test(line)
  );
  return lines.slice(start, end === -1 ? undefined : end + 1);
};

const errorAnnotationsOf = (lines) =>
  lines.filter((line) => line.startsWith(errorStart));

const summaryOf = (lines) =>
  failedTestsOf(lines) ?? [
    ...lines.slice(-tailLength),
    ...errorAnnotationsOf(lines.slice(0, -tailLength)),
  ];

const printRun = (run) => {
  process.stdout.write(`# ${run.workflowName} failed: ${run.url}\n`);
  for (const job of run.failedJobs) {
    const summary = summaryOf(linesOfFailedJob(job)).join("\n");
    process.stdout.write(`\n## ${job.name}\n${summary}\n`);
  }
};

const {
  positionals: [pr, ...extraArguments],
} = parseArgs({ allowPositionals: true });
if ((pr !== undefined && !/^\d+$/u.test(pr)) || extraArguments.length > 0) {
  process.stderr.write(`${usage}\n`);
  process.exit(2);
}

const commit = headCommitOf(pr);
const runs = runsWithFailedJobsOf(commit);
if (runs.length === 0) {
  process.stdout.write(`No failed job for ${commit}.\n`);
}
for (const run of runs) {
  printRun(run);
}
