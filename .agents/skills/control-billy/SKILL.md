---
name: control-billy
description: How to observe a change in the running Billy agent. Use when you prove app behavior in apps/agent, or when the merge policy asks for control CLI proof.
---

# Control Billy

`prove-it` says to observe the real thing. In Billy the real thing is the Worker, and `pnpm control` (in `apps/agent`) is how you reach it. `request` runs the real Worker with temporary storage, a fake Telegram API, and a fake model, so proof sends no messages, spends no money, and leaves no trace. `pnpm control --help` lists the commands; the [control CLI guide](../../../docs/verification/agent.md#control-cli) has the flags and the message prefixes that make the fake model call each tool.

## Principles

- **Drive the path you changed, and assert on its outcome.** Pick the prefix that makes the fake model call the tool you touched. Assert on the outcome that the change produces: the reply text with `--contains`, or, for silence and reactions, the line that `request` prints (`No Telegram send for the message ...`, `Telegram setMessageReaction ...`). A result that only proves the Worker started proves nothing about your change.
- **Show what the model gets.** A change to the prompt or to the stored history (a Write-back, a Stub, a status line) changes the request, not the fake reply. Add `--model-request` to print the newest model request. It shows the system text and each Conversation row. Quote the rows that show the change.
- **Know what the fake cannot show.** The fake model always follows the script. How the real model chooses tools is an Eval Case (`pnpm control eval`), which costs money and needs the owner's approval. Name that gap in the PR when it matters.
- **Extend the harness with the change.** `request` reaches the agent through the Telegram webhook only. When your change sits behind another route, or no prefix reaches it, extend `pnpm control` in `apps/agent/control` to send that request and check its result, and update the guide in the same PR. Proof that needs a manual step is proof the next agent skips.
- **Pairing is exact.** `request` takes as the reply the Channel messages that the Delivery of the input names (Operator route `/operator/deliveries`), so a Reminder never counts as the reply, and a failure notice that the Turn sent does. To prove a change that depends on a reply to a message of the agent, use `--reply-to-previous-reply`, with an earlier `--message` that the agent answers with text.
- **Send a file with `attach: <path>`.** A `--message "attach: <path>|<caption>"` reaches the agent as a Telegram file message, so a change of File intake needs no new harness. Ask about it later with `file: <words>`.
- **Prove the Mobile Channel through the device socket.** `request` drives Telegram only. For a change that the app sees, run `pnpm control device chat`: it pairs a Device, sends the texts over the device socket as the app does, and prints the answer from the Display transcript. Add `--approve` for an Approval press and `--send-twice` for a resend with one client message id. With `--url` and `--owner` it uses a running Instance; a local `pnpm control dev` is one with fakes, so it costs nothing. A Channel function belongs in the Channel contract suite (`test/channel-contract.test.ts`), so prove that both adapters pass it.
- **Routes change the map.** After a route change, run `pnpm control map` and commit the Feature Map; `pnpm verify` fails on drift.
- **Production stays the repository owner's.** Some control commands are protected actions ([decision 0037](../../../docs/decisions/0037-agent-merge-and-automations.md)). Before you run one, get explicit approval from the repository owner for that command. A command is protected when it does one of these:
  - It changes a deployed Instance or the Cloudflare account.
  - It makes a destructive data change outside temporary test storage.
  - It spends money, for example with a real model or Browser Run.
  - It sends an external message.

  To find if a command is protected, read its row in the [command table](../../../docs/verification/agent.md#control-cli). The Network column names the services that it contacts. The What it does column names the changes that it makes and the costs. Reason: a list of commands goes out of date when a command is added, but the rule does not. These are examples, not a full list:
  - `setup`, `setup-proof`, and `delete` change the Cloudflare account.
  - `eval`, `review-set`, `lab --real-model`, and `browser look-up` call the real model.
  - `request --remote-browser` spends Browser Run time.
  - `owner add`, `claim link`, `invite add`, and `cost-limit --limit` change a deployed Instance when `--url` is set to it.

Example: `pnpm control request --message "keep: buy a gift for Ana before Friday" --contains "Kept note"`.
