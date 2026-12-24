import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import nodePath from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("ci-failures.mjs", import.meta.url));

const commit = "0123456789abcdef0123456789abcdef01234567";

const failedTestLines = [
  "⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯",
  " FAIL  test/goals.test.ts > keeps the goal",
  " Test Files  1 failed | 54 passed (55)",
];

const logOf = (lines) =>
  lines
    .map((line) => `2026-12-24T10:46:21.2953804Z \u001B[31m${line}\u001B[39m\n`)
    .join("");

const fakeGitHub = (context, { runConclusion, jobs, logs }) => {
  const directory = mkdtempSync(nodePath.join(tmpdir(), "ci-failures-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const run = {
    databaseId: 7,
    workflowName: "Verify",
    conclusion: runConclusion,
    url: "https://github.example/runs/7",
  };
  const answers = {
    "pr view": commit,
    "run list": JSON.stringify([run]),
    "run view": JSON.stringify({ jobs }),
    ...Object.fromEntries(
      Object.entries(logs).map(([jobId, lines]) => [
        `repos/{owner}/{repo}/actions/jobs/${jobId}/logs`,
        logOf(lines),
      ])
    ),
  };
  writeFileSync(
    nodePath.join(directory, "gh"),
    `#!${process.execPath}
const answers = ${JSON.stringify(answers)};
const words = process.argv.slice(2);
const answer = answers[words[0] === "api" ? words.at(-1) : words.slice(0, 2).join(" ")];
if (answer === undefined) {
  process.stderr.write("unexpected gh call: " + words.join(" "));
  process.exit(1);
}
process.stdout.write(answer);
`,
    { mode: 0o755 }
  );
  return directory;
};

const failuresOf = (context, gitHub) =>
  spawnSync(process.execPath, [script, "1152"], {
    env: { ...process.env, PATH: fakeGitHub(context, gitHub) },
    encoding: "utf-8",
  });

test("prints the failed tests of a failed job while other jobs still run", (context) => {
  const run = failuresOf(context, {
    runConclusion: "",
    jobs: [
      { databaseId: 1, name: "Agent static", conclusion: "success" },
      { databaseId: 2, name: "Agent tests 6/7", conclusion: "failure" },
      { databaseId: 3, name: "Agent tests 7/7", conclusion: "" },
    ],
    logs: {
      2: [
        "Set up job",
        ...failedTestLines,
        "##[error]Process completed with exit code 1.",
        "Post job cleanup.",
      ],
    },
  });

  assert.equal(run.stderr, "");
  assert.equal(
    run.stdout,
    [
      "# Verify failed: https://github.example/runs/7",
      "",
      "## Agent tests 6/7",
      ...failedTestLines,
      "",
    ].join("\n")
  );
});

test("prints the end of the failed step when the log names no failed test", (context) => {
  const run = failuresOf(context, {
    runConclusion: "failure",
    jobs: [{ databaseId: 2, name: "Workspace", conclusion: "failure" }],
    logs: {
      2: [
        "Prepare all required actions",
        "##[group]Run pnpm check",
        "2 files have wrong formatting",
        "##[error]Process completed with exit code 1.",
        "Post job cleanup.",
      ],
    },
  });

  assert.equal(
    run.stdout,
    [
      "# Verify failed: https://github.example/runs/7",
      "",
      "## Workspace",
      "##[group]Run pnpm check",
      "2 files have wrong formatting",
      "##[error]Process completed with exit code 1.",
      "",
    ].join("\n")
  );
});

test("says that no job failed while the run is still in progress", (context) => {
  const run = failuresOf(context, {
    runConclusion: "",
    jobs: [{ databaseId: 3, name: "Agent tests 7/7", conclusion: "" }],
    logs: {},
  });

  assert.equal(run.stdout, `No failed job for ${commit}.\n`);
});
