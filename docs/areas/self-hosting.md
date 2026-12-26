# Self-hosting

The rules of the commands that an Operator runs from a clone of this repository, spec [#189](https://github.com/kacperborowieckb/billy/issues/189). Terms follow [CONTEXT.md](../../CONTEXT.md): Operator and Instance.

Built: the launcher, `./billy setup` for a new Instance ([#1239](https://github.com/kacperborowieckb/billy/issues/1239)), and `./billy delete` ([#1236](https://github.com/kacperborowieckb/billy/issues/1236)). Not built: an update of a deployed Instance ([#1240](https://github.com/kacperborowieckb/billy/issues/1240)) and Chrome ([#1241](https://github.com/kacperborowieckb/billy/issues/1241)).

The code is in `billy`, `tools/launch-billy.mjs`, and, in `apps/agent/control`, `setup/`, `instance/`, and `cloudflare/`. The reasons are in decisions [0154](../decisions/0154-self-hosting-is-a-clone-and-one-command.md) and [0155](../decisions/0155-the-person-makes-the-telegram-bot-in-botfather.md). The facts about Cloudflare are in the [record of 2026-12-26](../research/2026-12-26-cloudflare-instance-delete.md).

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

## Setup

- **What it asks.** The Cloudflare login, the token of a Telegram bot, and the model: an Anthropic key, or Cloudflare credits with a token. Setup makes all other secrets itself. It checks each value at once with a harmless request, and asks again until the value works. With an Anthropic key it says that Web Search needs Cloudflare credits.
- **An account that is not ready.** For a missing Workers Paid plan, R2, or `workers.dev` address, setup shows the link and waits. An answer that it does not know means "cannot tell", so it goes on. The answer about the plan is not proven on an account without the plan, so the person can go on there.
- **It makes nothing before all values work.** Then it makes the bucket and the D1 database, applies the Directory migrations, and deploys the Worker with all its bindings and secrets in one step.
- **A bot that works for a different address.** Setup asks before it moves the bot, because the bot then stops there.
- **The Worker connects its own bot** (`POST /operator/telegram-webhook/set`), because only the Worker keeps the bot token.
- **The end.** Setup shows the Claim Link with a QR code, waits 10 minutes for the tap and 2 minutes for the first message, and says "Billy is alive" only after that message. For an Owner who came without a Claim Link, it says that it did not wait for a message. The last screen has the link of the bot, the base cost, the command to delete, how an update will work, and the optional `/setdomain` step in BotFather for the Connect buttons.
- **Each run reads the account first.** When the Worker exists, setup asks for no value and goes on with the webhook and the claim. When a deploy stopped after the upload of the Worker, setup finishes it (address, cron, and Workflow). It does not yet change the version, the bot, or the model. When only the bucket or the database exists, setup uses it. When the Directory has an Owner but the Worker is gone, setup stops and gives the delete command, because the keys of that Owner's data are lost.
- **The config of the Instance** comes from `wrangler.jsonc` with the names of the Instance. Setup writes it only to a private temporary folder and removes it. No value of an Instance is in a tracked file. The engine is `browser-run`, so no container and no Docker are necessary. AI Gateway uses the gateway `default`, which Cloudflare makes itself.
- **The Operator token** is the only secret that stays on the computer: the file `operator-token` in the folder of the Instance, mode 0600. When it is lost or old, the next run gives the Worker a new one.
- **No secret value** is in the output, a log of `wrangler`, a process argument, or a tracked file. The secrets go to `wrangler` in a file with mode 0600 in the private folder.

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

- Setup waits for the first message because a deployed Worker does not prove that the bot, the key, and the credits work together.
- Setup keeps no record of its steps. The account is the only record that is always true, also after a stop or from a different computer.
- The Worker goes first because it stops all new work: a live Worker can write a new file between the last file delete and the bucket delete.
- The Worker removes its own webhook because Cloudflare never shows the bot token again. Asking the Operator for the token is one more secret to find and paste, and an Operator token on one computer does not work from a different one.
- The command does not keep a list of resources in a local file, so it works from any computer.
- A command that says "deleted" while something still costs money is worse than one that fails, so the check at the end decides the exit code.
