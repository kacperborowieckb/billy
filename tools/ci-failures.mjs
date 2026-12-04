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

const failedRunsOf = (commit) =>
  JSON.parse(
    readGitHub([
      "run",
      "list",
      "--commit",
      commit,
      "--json",
      "databaseId,workflowName,conclusion,url",
    ])
  ).filter((run) => run.conclusion === "failure");

const cleanLine = (line) =>
  stripVTControlCharacters(line)
    .replaceAll(escapedColorCode, "")
    .replace(timestamp, "");

const jobLinesOf = (log) => {
  const jobs = new Map();
  for (const line of log.split("\n")) {
    const [job, , ...text] = line.split("\t");
    if (text.length > 0) {
      jobs.set(job, [...(jobs.get(job) ?? []), cleanLine(text.join("\t"))]);
    }
  }
  return jobs;
};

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
  lines.filter((line) => line.startsWith("##[error]"));

const summaryOf = (lines) =>
  failedTestsOf(lines) ?? [
    ...lines.slice(-tailLength),
    ...errorAnnotationsOf(lines.slice(0, -tailLength)),
  ];

const printRun = (run) => {
  process.stdout.write(`# ${run.workflowName} failed: ${run.url}\n`);
  const log = readGitHub([
    "run",
    "view",
    String(run.databaseId),
    "--log-failed",
  ]);
  for (const [job, lines] of jobLinesOf(log)) {
    process.stdout.write(`\n## ${job}\n${summaryOf(lines).join("\n")}\n`);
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
const runs = failedRunsOf(commit);
if (runs.length === 0) {
  process.stdout.write(`No failed workflow run for ${commit}.\n`);
}
for (const run of runs) {
  printRun(run);
}
