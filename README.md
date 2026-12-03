# Billy

> [!WARNING]
> **Billy is in early development and is not ready for use yet.** Star or watch the repository to know when the first version is ready.

Billy the Beaver is a proactive personal agent that runs the small parts of your life for you: after a short setup, it writes first, keeps your reminders, plans, and habits on track, and does the work you give it, safely. `apps/agent` holds the agent Worker. Its verification guide is [docs/verification/agent.md](docs/verification/agent.md).

Use the Node.js and pnpm versions specified in `package.json`.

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
