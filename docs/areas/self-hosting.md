# Self-hosting

The rules of the commands that an Operator runs from a clone of this repository, spec [#189](https://github.com/kacperborowieckb/billy/issues/189). Terms follow [CONTEXT.md](../../CONTEXT.md): Operator and Instance.

Built: the launcher and `./billy delete` ([#1236](https://github.com/kacperborowieckb/billy/issues/1236)). `./billy setup` is not built ([#1239](https://github.com/kacperborowieckb/billy/issues/1239)).

The code is in `billy`, `tools/launch-billy.mjs`, and, in `apps/agent/control`, `instance/` and `cloudflare/`. The facts about Cloudflare are in the [record of 2026-12-26](../research/2026-12-26-cloudflare-instance-delete.md).

## The launcher

- **`./billy <command>`** runs on macOS, Linux, and WSL. It first checks Node.js (the version in `package.json`) and pnpm, and says how to get a missing one. Then it installs the packages of the agent and runs the control CLI. It is not a second CLI.
- **The Cloudflare login** is the login of `wrangler`. When there is none, the command starts it in the browser. The command keeps the token in memory only, and `wrangler` writes no log file.
- **The account.** With one account there is no question. With more than one, the command asks.

## Names

An Instance has a name, `billy` by default, and `--name` gives a different one. It has lowercase letters, digits, and hyphens, at most 40 characters. The names of its resources are:

| Resource | Name |
| --- | --- |
| Worker | `<name>-agent` |
| Workflow | `<name>-background-job` |
| D1 database (the Directory) | `<name>-directory` |
| R2 bucket | `<name>-files` |
| Container application | `<name>-agent-ownercomputer` |
| Image repository | `<name>-agent-ownercomputer-chrome` |
| Files on the computer of the Operator | `~/.config/billy/<account id>/<name>/` (or under `XDG_CONFIG_HOME`) |

## Delete

- **What it finds.** The Worker names the D1 database and the bucket. A Workflow is found by the Worker that owns it, and Durable Objects too. The container application and the images are found by their full name, and the application also by its Durable Object. When the Worker does not exist, the D1 database and the bucket are found by their full name. A part of a name is never enough: `billy` does not match `billy-2-files`.
- **A Worker that is not Billy.** When the Worker with the name has no Personal Agent, the command stops and changes nothing.
- **The confirmation.** It shows the account, the Instance, and each part with its size where known. It changes nothing before the Operator types the name of the Instance. There is no undo, no export, and no flag that skips the question.
- **The order.** The Telegram webhook, then the Worker with its secrets and its Durable Objects, then the container application, the Workflow, the D1 database, the files with their bucket, and each image. The files on the computer go last, when nothing else is left. A D1 database or a bucket with a name that is not in the table above goes before the Worker, because only the Worker knows it. When one of them or the Worker cannot be deleted, all other parts stay, and the next run finds them.
- **The Telegram webhook.** Only the Worker has the bot token. The command gives the Worker a new random Operator token and asks it to remove the webhook (`POST /operator/telegram-webhook/remove`). The Worker removes only a webhook that points to itself. When this does not work, the command says so and goes on.
- **The check at the end.** The command reads the account again, also for resources that only have the names of the Instance. It waits up to 25 seconds for lists that are late. It names each part that is left and exits with 1. The next run goes on with what is left.
- **The last screen** lists what only the Operator can remove, with links. It also says that unused image layers can stay: Cloudflare has only one call for them, and it cleans the whole account.
- **The old names.** `./billy delete --name assistant` deletes an Instance with the old names. No other name reaches it. The marketing site `assistant-site` matches no name of a resource above.
- **No secret value** is in the output, a log, a process argument, or a tracked file.

## Why

- The Worker goes first because it stops all new work: a live Worker can write a new file between the last file delete and the bucket delete.
- The Worker removes its own webhook because Cloudflare never shows the bot token again. Asking the Operator for the token is one more secret to find and paste, and an Operator token on one computer does not work from a different one.
- The command does not keep a list of resources in a local file, so it works from any computer.
- A command that says "deleted" while something still costs money is worse than one that fails, so the check at the end decides the exit code.
