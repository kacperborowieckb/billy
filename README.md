# Billy

> [!WARNING]
> **Billy is in early development.** You can run your own Billy now, but expect rough edges. What is not tested yet is in [What to know before you start](#what-to-know-before-you-start). Star or watch the repository to know when the first version is ready.

Billy the Beaver is a proactive personal agent that runs the small parts of your life for you: after a short setup, he writes first in Telegram, keeps your reminders, plans, and habits on track, and does the work you give him, safely.

- [Run your own Billy](#run-your-own-billy)
- [License](#license)
- [Work on the code](#work-on-the-code)

## Run your own Billy

Your Billy runs in your own account at [Cloudflare](https://www.cloudflare.com/), a company that runs programs on the internet for you. You need no server, and your computer can be off. One command sets everything up. You do not need to know Cloudflare or write code.

### What you need

| What | Why |
| --- | --- |
| A computer with macOS or Linux, or Windows with [WSL](https://learn.microsoft.com/windows/wsl/install) | You run the commands in its terminal |
| [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/en/download) 24.15 or later, and [pnpm](https://pnpm.io/installation) | They get and start the setup |
| A [Cloudflare account](https://dash.cloudflare.com/sign-up) with the Workers Paid plan | Billy lives there. Setup gives you the link when the plan is missing |
| [Telegram](https://telegram.org/) | You talk with Billy there |
| An [Anthropic API key](https://platform.claude.com/settings/keys), or credits that you buy at Cloudflare | They pay for the AI model that Billy thinks with |
| Optional: [Docker](https://docs.docker.com/get-started/get-docker/) | It gives Billy his own Chrome, so more websites work |

With an Anthropic key, Billy cannot search the web. With Cloudflare credits he can. All else is the same, and you can change your choice later.

### Set Billy up

```sh
git clone https://github.com/kacperborowieckb/billy.git
cd billy
./billy setup
```

The command asks you for three things and explains each one when it asks:

1. **Log in to Cloudflare** in the browser.
2. **The token of a Telegram bot.** You make the bot in Telegram with [BotFather](https://t.me/BotFather) and copy one line.
3. **How you pay for the AI model:** the Anthropic key, or the Cloudflare credits with a token.

What you paste is not shown on the screen. Then the command shows a link and a QR code. Open it in Telegram and tap the button. Billy writes to you, and the terminal says "Billy is alive".

After that, the command adds Chrome when Docker runs. You can chat with Billy in this time. Without Docker, Billy works too, and the next `./billy setup` adds Chrome.

If the command stops, read its last lines and run it again. It goes on from where it stopped.

### What it costs

| What | Price |
| --- | --- |
| The Workers Paid plan of Cloudflare | [5 USD each month](https://developers.cloudflare.com/workers/platform/pricing/) for the whole account, also when you do not use Billy |
| The AI model | It depends on how much you use Billy. Billy stops at 3 USD a day and 30 USD a month for each person |
| Storage, and the machine for Chrome | The plan includes an amount of each ([Workers](https://developers.cloudflare.com/workers/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/), [Containers](https://developers.cloudflare.com/containers/pricing/)). Above it, Cloudflare charges for the use. The machine costs at most about 0.20 USD for each hour that it runs |

So one person pays 5 USD a month plus the use of the model, which stops at about 30 USD a month if you do not change that limit. The model is Claude Haiku 5.5: [0.10 USD for a million tokens in and 0.50 USD for a million tokens out](https://platform.claude.com/docs/en/about-claude/pricing), and more for very long requests. A token is a part of a word. Cloudflare adds [5% when you buy credits](https://developers.cloudflare.com/ai-gateway/features/unified-billing/). The prices are from 2026-12-26. We have no measured average for a normal month yet.

### Update Billy

In the folder `billy`:

```sh
git pull
./billy setup
```

Billy keeps everything that he knows, and your settings stay.

To change how you pay for the model, run `./billy setup --change-model`.

### Delete Billy

```sh
./billy delete
```

The command shows everything that it will remove, and changes nothing before you type the name `billy`. **There is no undo and no copy:** all chats, notes, reminders, and files of each person who uses this Billy are gone.

At the end it reads your account again. If something is left, it says what, and you run it again. It also lists what only you can remove, for example the Telegram bot and the paid plan. The plan costs money until you cancel it.

### What to know before you start

- The setup was tested on Linux, with a stand-in for Telegram and for the AI model. The first run with a real bot and a real model is still open ([#1242](https://github.com/kacperborowieckb/billy/issues/1242)).
- Nobody has tested macOS and WSL yet. Windows without WSL does not work.
- To connect services such as Notion, do the last step that setup shows (`/setdomain` in BotFather). Google Calendar and Gmail need [more steps](docs/verification/agent.md#pre-registered-oauth-clients).
- All rules of the commands are in [Self-hosting](docs/areas/self-hosting.md).

## License

Billy has the [PolyForm Noncommercial License 1.0.0](LICENSE). In plain words:

- **Free:** you can use, change, and share Billy for yourself, for a hobby, for study, and for other work that is not commercial. Charities, schools, public research, and government institutions can use him too.
- **Not included:** commercial use, for example in a company or in a product that you sell. It needs a separate license from the owner of this repository.
- When you give Billy to another person, give them the license too.

This is only a summary. The text in [LICENSE](LICENSE) decides. Parts from other people keep their own license, for example the [handwriting font](packages/pen-paper/src/OFL.txt).

## Work on the code

`apps/agent` holds the agent Worker. Its verification guide is [docs/verification/agent.md](docs/verification/agent.md). Use the Node.js and pnpm versions specified in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm verify
```

- [Vision](docs/product/vision.md), [MVP](docs/product/mvp.md), and [architecture](docs/product/architecture.md)
- [Ubiquitous language](CONTEXT.md)
- [Contributing and issue priorities](CONTRIBUTING.md)
- [Repository foundation](docs/decisions/0001-repository-foundation.md)
- [Agent merge and automations](docs/decisions/0037-agent-merge-and-automations.md)
- [Primitives catalog](docs/primitives/README.md)
- [Self-verification and current Actions limit](docs/verification/README.md)
