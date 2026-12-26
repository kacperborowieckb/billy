# 0154: Self-hosting is a clone and one command

Status: accepted

Date: 2026-12-26

Issue [#1239](https://github.com/kacperborowieckb/billy/issues/1239), part of the spec [#189](https://github.com/kacperborowieckb/billy/issues/189). The spec gives the decision. The rules marked "(chosen in this record)" are choices of this record. The current rules are in [Self-hosting](../areas/self-hosting.md).

It supersedes in part:

- [0001](0001-repository-foundation.md): there is no package `create-billy`.
- [0003](0003-runtime-and-model-stack.md): self-hosting has no "Deploy to Cloudflare" button and no installer package.
- [0005](0005-model-transport-and-billing.md): setup does not create the gateway or its token, and it does not offer BYOK ([0153](0153-a-second-model-path-with-an-anthropic-key.md)).

## Decision

1. **A clone and `./billy setup`.** The person clones the repository and runs one command. The command is a part of the control CLI of `apps/agent`. It is not a second CLI.
2. **The account is the record.** Setup writes no file about its progress. Each run reads the account and goes on from what it finds, so setup and update can use one path.
3. **The Worker sets its own webhook** (chosen in this record). Only the Worker keeps the bot token, so a later run needs only the Operator token.
4. **The gateway is `default`** (chosen in this record). Cloudflare makes this gateway at the first request. The person makes the token, because the Cloudflare login has no permission for it.

## Why

- With no package there is nothing to publish, and an update is a `git pull`.
- The clone has all the code and the docs, so a person or their agent can read and change what they run.

## Rejected

- **An npm package such as `create-billy`.** The start is faster, but each change needs a release, and the package and the repository can differ.
- **A "Deploy to Cloudflare" button.** Its documentation does not list Workflows or Containers, and Billy needs Workflows.
- **A config file for each Instance in the clone** (chosen in this record). It can go into a commit by mistake, and it can differ from the account.

## Consequences

- The person needs Git, Node.js, and pnpm. The launcher says how to get a missing one.
- The first run installs the packages of the agent, which needs more time than one small package.
