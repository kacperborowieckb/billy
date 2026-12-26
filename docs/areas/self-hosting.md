# Self-hosting

The rules of the commands that an Operator runs from a clone of this repository, spec [#189](https://github.com/kacperborowieckb/billy/issues/189). Terms follow [CONTEXT.md](../../CONTEXT.md): Operator and Instance.

Built: the launcher, `./billy setup` for a new Instance ([#1239](https://github.com/kacperborowieckb/billy/issues/1239)) and for an [update](#update) ([#1240](https://github.com/kacperborowieckb/billy/issues/1240)), the [Chrome](#chrome) of Billy ([#1241](https://github.com/kacperborowieckb/billy/issues/1241)), and `./billy delete` ([#1236](https://github.com/kacperborowieckb/billy/issues/1236)). The steps for a person are in the [README](../../README.md#run-your-own-billy). The first run with a real bot and a real model is open ([#1242](https://github.com/kacperborowieckb/billy/issues/1242)).

The code is in `billy`, `tools/launch-billy.mjs`, and, in `apps/agent/control`, `setup/`, `instance/`, and `cloudflare/`. The reasons are in decisions [0154](../decisions/0154-self-hosting-is-a-clone-and-one-command.md), [0155](../decisions/0155-the-person-makes-the-telegram-bot-in-botfather.md), [0156](../decisions/0156-an-update-keeps-the-settings-of-the-operator.md), and [0157](../decisions/0157-setup-adds-the-real-chrome-after-the-first-message.md). The facts about Cloudflare are in the [record of 2026-12-26](../research/2026-12-26-cloudflare-instance-delete.md).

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

`wrangler.jsonc` has the names of the Instance `billy`, but it is not the configuration of an Instance. A plain `wrangler deploy` updates the code of `billy` and replaces all its variables with the values of the repository. So the Connect buttons stop, the model path and the engine change, and `SETUP_RECORD` is gone. The next setup then keeps the wrong values as if the Operator had set them. To repair it, delete these variables in the dashboard and run `./billy setup`: `EDGE_PUBLIC_URL`, `AI_GATEWAY_URL`, `MODEL_BILLING`, `MODEL_PATH`, and `WEB_SEARCH_PROVIDER`. The data and the secrets stay.

## Setup

- **What it asks.** The Cloudflare login, the token of a Telegram bot, and the model: an Anthropic key, or Cloudflare credits with a token. Setup makes all other secrets itself. It checks each value at once with a harmless request, and asks again until the value works. With an Anthropic key it says that Web Search needs Cloudflare credits.
- **An account that is not ready.** For a missing Workers Paid plan, R2, or `workers.dev` address, setup shows the link and waits. An answer that it does not know means "cannot tell", so it goes on. The answer about the plan is not proven on an account without the plan, so the person can go on there.
- **It makes nothing before all values work.** Then it makes the bucket and the D1 database, applies the Directory migrations, and deploys the Worker with all its bindings and secrets in one step.
- **A bot that works for a different address.** Setup asks before it moves the bot, because the bot then stops there.
- **The Worker connects its own bot** (`POST /operator/telegram-webhook/set`), because only the Worker keeps the bot token.
- **The end.** Setup shows the Claim Link with a QR code, waits 10 minutes for the tap and 2 minutes for the first message, and says "Billy is alive" only after that message. For an Owner who came without a Claim Link, it says that it did not wait for a message. The last screen has the link of the bot, the base cost, the commands to update, to change the model, and to delete, and the optional `/setdomain` step in BotFather for the Connect buttons.
- **Each run reads the account first.** When the Worker exists, setup asks for no value that the Instance has, [updates](#update) it when its version differs, and goes on with the webhook and the claim. When a deploy stopped after the upload of the Worker, setup finishes it (address, cron, and Workflow). It does not change the bot. When the bot token is old, setup gives the command that stores a new one, and all data stays. When only the bucket or the database exists, setup uses it. When the Directory has an Owner but the Worker is gone, setup stops and gives the delete command, because the keys of that Owner's data are lost. When the Worker is gone but its container application is still there, setup stops with the same command, because a new deploy would fail.
- **The name `assistant`.** After the login, setup refuses it before it reads or changes the Instance: it belongs to an Instance from before setup, and only delete works with it.
- **The config of the Instance** comes from `wrangler.jsonc` with the names of the Instance. Setup writes it only to a private temporary folder and removes it. No value of an Instance is in a tracked file. The first deploy has the engine `browser-run` and no container, so it needs no Docker. The [Chrome step](#chrome) comes after it. AI Gateway uses the gateway `default`, which Cloudflare makes itself.
- **The Operator token** is the only secret that stays on the computer: the file `operator-token` in the folder of the Instance, mode 0600. When it is lost or old, the next run gives the Worker a new one.
- **No secret value** is in the output, a log of `wrangler`, a process argument, or a tracked file. The secrets go to `wrangler` in a file with mode 0600 in the private folder.

## Chrome

After the last screen, setup gives Billy his own Chrome: the [Owner Computer](browser.md#the-owner-computer) with the engine `computer`. The person can chat in this time.

- **The steps.** Setup builds the image with Docker, sends it to the registry of the account, and deploys the Worker with the container. Then a second deploy changes `BROWSER_ENGINE` to `computer` and keeps the tag of the image in `SETUP_RECORD`. Until this last step a new Instance works on `browser-run`.
- **No Docker.** Setup says that Docker is missing and ends with success. The next `./billy setup` adds Chrome. When the image is already in the registry, no Docker is necessary.
- **A failure.** The last screen came already, and Billy works. Setup says that only the Chrome step did not finish, gives the command for the next run, and exits with 1. That run goes on from what is done.
- **On the computer of the Operator.** The build runs in Docker and stops with setup, also after Ctrl+C. Setup removes the image after the push. The build cache of Docker and the login of `wrangler` to the registry, which is valid for 15 minutes, stay.
- **When an update brings a new image.** The tag of the image is a hash of the files in `apps/agent/owner-computer`, and `SETUP_RECORD` keeps the tag that the Instance has. When the hash of the clone differs, setup builds and deploys the new image. Without Docker, the earlier image stays, and setup says it.
- **An Operator who does not want it.** Setup changes the engine only one time. An Operator who has Chrome and sets `BROWSER_ENGINE` to `browser-run` keeps `browser-run`.
- **A container whose link is lost.** The Worker names its container in its metadata, and a different tool can remove this link. When the engine is `computer`, the next setup repairs it.

## Update

`git pull` and `./billy setup` again. The words of the last screen are "Billy is updated" or "Billy is up to date".

- **What stays.** The Owners and their data, the daily cost limits, all secrets, the engine (after the first [Chrome step](#chrome)), the container, the names of the bucket and of the database, and these settings of the Worker: logs, Logpush, tail Workers, limits, placement, cache, and preview URLs.
- **The variables.** Setup keeps a variable that the Operator changed and names it. All others get the value of the new version. When the Operator and the version both changed one, the value of the Operator stays, and setup says how to get the other one: delete the variable in the dashboard and run the command again. `MODEL_ROUTES` follows this rule for each route and each task. A variable that Billy does not know stays too. When a version ships the same value that the Operator set, the setting counts as unchanged again, and later versions can change it.
- **How setup knows.** The variable `SETUP_RECORD` of the Worker has the commit and a short hash of each value that the last setup shipped. An Instance with no record keeps each value that differs.
- **What the Instance decides alone.** `BROWSER_ENGINE`, `EDGE_PUBLIC_URL`, `MODEL_PATH`, `MODEL_BILLING`, `WEB_SEARCH_PROVIDER`, `AI_GATEWAY_URL`, and `AI_GATEWAY_ID` never take a new shipped value.
- **What the version decides alone.** The bindings, the cron, the Workflow, and the compatibility settings. The `workers.dev` address goes on, because setup uses it.
- **An edit of a variable in `wrangler.jsonc` of the clone** that is in no commit wins over the value of the Instance, and setup names each setting of the Operator that it replaces. It does not win for the variables that the Instance decides alone, or for the settings of the Worker above. A later update from a clean clone keeps it as a setting of the Operator.
- **An older clone** is refused. When the clone does not contain the running commit, setup asks if it is the right version.
- **The same version** makes no new deploy when the clone has no changes that are in no commit. It deploys again when the newest version of the Worker does not run, for example after a stop between the upload and the start, or after a rollback.
- **A setting that the new version cannot read** stops the update before any change, and setup names the variable.
- **A failure.** Setup reads which version runs and says it: the earlier one still runs, the new one runs but its deploy is not finished, or Cloudflare did not say. When the new version is deployed and does not answer, or answers with errors, setup gives the commands that go back to the earlier one.
- **The model.** `./billy setup --change-model` asks for the model choice and its key again. With the same choice only the key changes, and `MODEL_BILLING` stays. The secret of the earlier choice stays on the Worker and is not used. After a change from an Anthropic key to Cloudflare credits, Web Search is on.
- **The image of Chrome** changes only when its files changed ([Chrome](#chrome)).

## Delete

- **What it finds.** The Worker names the D1 database and the bucket. A Workflow is found by the Worker that owns it, and Durable Objects too. The container application and the images are found by their full name, and the application also by its Durable Object. When the Worker does not exist, the D1 database and the bucket are found by their full name. A part of a name is never enough: `billy` does not match `billy-2-files`.
- **A Worker that is not Billy.** When the Worker with the name has no Personal Agent, the command stops and changes nothing.
- **The confirmation.** It shows the account, the Instance, and each part with its size where known. It changes nothing before the Operator types the name of the Instance. There is no undo, no export, and no flag that skips the question.
- **The order.** The Telegram webhook, then the Worker with its secrets and its Durable Objects, then the container application, the Workflow, the D1 database, the files with their bucket, and each image. The files on the computer go last, when nothing else is left. A D1 database or a bucket with a name that is not in the table above goes before the Worker, because only the Worker knows it. When one of them or the Worker cannot be deleted, all other parts stay, and the next run finds them.
- **The Telegram webhook.** Only the Worker has the bot token. The command gives the Worker a new random Operator token and asks it to remove the webhook (`POST /operator/telegram-webhook/remove`). The Worker removes only a webhook that points to itself. When this does not work, the command says so and goes on. A Worker from before [#1236](https://github.com/kacperborowieckb/billy/issues/1236) has no such route, so its webhook always stays. Then Telegram sends the messages to an address that does not exist, and nobody reads them. The person has two ways: setup with the same bot, which shows the old address and asks to move the bot, or a delete of the bot in BotFather.
- **The check at the end.** The command reads the account again, also for resources that only have the names of the Instance. It waits up to 25 seconds for lists that are late. It names each part that is left and exits with 1. The next run goes on with what is left.
- **The last screen** lists what only the Operator can remove, with links. It also says that unused image layers can stay: Cloudflare has only one call for them, and it cleans the whole account.
- **The old names.** `./billy delete --name assistant` deletes an Instance with the old names. No other name reaches it. Since [#1242](https://github.com/kacperborowieckb/billy/issues/1242), `main` cannot update such an Instance: the configuration names the stores of `billy`, so a deploy with `--name assistant-agent` would take the Instance away from its data. The marketing site `assistant-site` matches no name of a resource above.
- **No secret value** is in the output, a log, a process argument, or a tracked file.

## Why

- Setup waits for the first message because a deployed Worker does not prove that the bot, the key, and the credits work together.
- Setup keeps no record of its steps. The account is the only record that is always true, also after a stop or from a different computer.
- The Worker goes first because it stops all new work: a live Worker can write a new file between the last file delete and the bucket delete.
- The Worker removes its own webhook because Cloudflare never shows the bot token again. Asking the Operator for the token is one more secret to find and paste, and an Operator token on one computer does not work from a different one.
- The command does not keep a list of resources in a local file, so it works from any computer.
- A command that says "deleted" while something still costs money is worse than one that fails, so the check at the end decides the exit code.
