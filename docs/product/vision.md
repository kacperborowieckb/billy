# Vision

The product name is Billy, and Billy the Beaver is its mascot.

Terms follow [CONTEXT.md](../../CONTEXT.md). The research source is [the Cloudflare feasibility study](../research/2026-11-12-cloudflare-feasibility.md).

## One sentence

A proactive personal agent that runs the small parts of your life for you: after a short setup, it writes first, keeps your reminders, plans, and habits on track, and does the work you give it, safely.

## The goal

After the first setup and a few days of use, the Owner can mostly forget about Billy. Billy does not wait for a question. Most conversations start with Billy: a plan for the day, a reminder at the right time, a check-in on a habit, a follow-up on something that stopped, or an offer to take a task off the Owner's hands. The Owner answers in one tap or one short message.

Billy helps the Owner to:

- **Simplify.** Billy keeps track of what the Owner said, promised, and planned, so the Owner does not have to.
- **Outsource.** Billy does the work in the Owner's connected services, such as the calendar, email, and notes.
- **Plan.** Billy plans the day and the week from the Owner's goals, calendar, and open items.
- **Build habits and reach goals.** The Owner says in any words what to track or improve, for example "help me read more" or "log my gym sessions". Billy sets up a Routine and asks at the right time with buttons. It records the answers and answers each question about the record with numbers that code computes. It suggests the next step, and nothing in the setup changes without a tap of the Owner.
- **Improve.** Over time, Billy helps the Owner become the person they want to be, at the pace they choose.

## Problem

- People keep their life in many places: notes apps, chats, reminders, email, calendars, and their own head. They lose things, and they forget to follow up.
- Notes apps, reminder apps, and habit apps are passive. The person must remember to open them, to search, and to set every reminder. Most people stop after a few weeks.
- Chat assistants answer well, but they wait for a question. They do not come back on their own, and they do not do the work.
- Hosted assistants keep the most private data on someone else's servers, and the person cannot change how they behave.

## Users

1. **The repository owner now.** One Owner on the production Instance, in daily use ([#190](https://github.com/kacperborowieckb/billy/issues/190)).
2. **2 or 3 testers next.** Friends of the repository owner. They join the same Instance by invite. Each tester is a separate Owner with a separate Personal Agent and separate data. The Operator pays their model cost, limited by a cost Budget for each Owner. They use Telegram first.
3. **Self-hosters.** People who run their own Instance for personal use. They clone the repository and run one command ([Self-hosting](../areas/self-hosting.md), [#189](https://github.com/kacperborowieckb/billy/issues/189)). Personal and other noncommercial use is free, and commercial use needs a separate license from the repository owner ([decision 0158](../decisions/0158-the-license-is-polyform-noncommercial.md)).
4. **A hosted product later.** People who cannot deploy software. No decision now may block it.

## Value

For the Owner:

- **Billy comes to you.** A daily plan, reminders, habit check-ins, and follow-ups, without a request, within Quiet Hours and a Budget.
- **Nothing gets lost.** Capture is one message. Recall answers in plain language and names its source.
- **Work gets done.** Billy acts in connected services. It asks first for each change that the Owner cannot undo.
- **One character you like.** Billy has one voice that the Owner picks, and it learns the Owner's style.
- **Your data stays yours.** Each Owner has separate storage. Forget really deletes.
- **It can be trusted.** It reports only what it can confirm. Safety rules live in code, not only in the prompt.

For the Operator:

- One Instance serves the Operator and a few invited Owners, each with a cost Budget.
- A fork can change behavior, add a Channel, or add a Skill without changes to the core.

For the future hosted business:

- The same code serves many Owners, with isolation by structure (one Personal Agent and one database for each Owner).
- Usage is measured for each Owner from day one, so paid plans can be priced and enforced.

## Principles

1. **Proactive by default.** Billy starts the conversation when it can help. The Owner should not have to remember to open Billy. Limits (Quiet Hours, Budgets, Merge, "less of this") keep it useful and not annoying. Each Proactive Message records its Outcome, so the behavior can be tuned.
2. **Setup once, then it runs.** A short onboarding collects the Owner's goals and habits, daily rhythm, connected services, and Billy's voice. After that, Billy sets its own Schedules and keeps them current.
3. **Autonomy grows with trust.** Today Billy makes undoable local changes freely and shows them in a Receipt, offers bigger changes as a Proposal with one button, and asks for Approval for each change that the Owner cannot undo. Later the Owner can give more autonomy for one kind of action. Code always enforces the limit.
4. **Behaves like a person in a chat.** One character in every message. It acknowledges at once, merges bursts of messages, sends short messages without markdown, and keeps the chat free during long work.
5. **Honest results.** Billy never says "done" or "sent" when it cannot confirm it. Numbers about the Owner's records come from code, not from the model: from a query that code runs, or from a Script that the model writes and code runs over the records ([decision 0107](../decisions/0107-code-mode-and-read-only-compute.md)).
6. **Guardrails in code.** Call classes, Approvals, Auto-review, and blocked actions are code. Untrusted Content is never an instruction.
7. **Memory the Owner controls.** Memory is a small knowledge base that Billy builds and the Owner can read, undo, and delete.
8. **Few general primitives, not many features.** Channel, Event, Schedule, Note, Open Loop, Journal, MCP Connection, Pending Approval, and the Behavior Config. A new primitive comes only when a real use needs it. Repeated personal work is one Routine that composes Trackers, Check-ins, and Metrics ([0094](../decisions/0094-routines-trackers-and-coaching.md)), not one feature for each habit, log, or goal. Build as little as possible, because each new model makes some of the harness unnecessary.
9. **Multi-owner by design.** Every operation runs for one Owner. Invited testers, self-hosting, and the hosted product use the same code.
10. **Reliability from the first version.** Every Turn has a Trace. Every failure becomes an Eval.
11. **The MVP limits scope, not quality.** The MVP builds fewer features. It does not take short paths. Each part it builds uses the design that the long-term product needs. A temporary solution is not permitted unless a decision record names it, gives the reason, and states when it is replaced.

## Channels

- **Telegram** is the first Channel, because the testers already have it.
- **The mobile app** (`apps/mobile`, [decision 0043](../decisions/0043-mobile-app-stack.md)) is the second Channel. Its work started on 2026-12-04, in parallel with the MVP ([decision 0092](../decisions/0092-mobile-channel.md)). One Owner can use both Channels at the same time, with one Conversation, and Billy answers in the Channel where the Owner wrote. Both Channels are full Channels: each one supports chat, Approvals, Proposals, and Proactive Messages. The app adds what a chat cannot show, such as widgets, Live Activities, and views of habits and plans.

## Direction (after the MVP)

These directions are wanted, but each one needs its own grilling session and decision record before we build it. The order can change. The ideas are collected in [#525](https://github.com/kacperborowieckb/billy/issues/525).

- **More autonomy:** standing permission from the Owner for one kind of action, so fewer taps are needed.
- **Background Jobs:** long work in durable workflows (overnight research, a long PDF), so the chat stays free. Other directions depend on it. Each step is one Job Turn, which can run Scripts, and each change waits for the Owner ([decision 0108](../decisions/0108-background-job.md)).
- **Files and more capture:** voice memos, photos, and PDFs, stored for each Owner. Their intake is decided ([decision 0106](../decisions/0106-file-intake.md)): a photo or a PDF is Untrusted Content, and a voice message that the Owner records is the Owner's own words.
- **Code mode:** the model writes a Script that runs in an isolate with no network, reads frozen snapshots of the Owner's records, and returns an exact result and typed Intents. One Call Runner runs each Intent through the same gate as a call of the model. It is the engine of exact answers that the query language cannot give, and later of Background Jobs, Triggers, and the browser ([decision 0107](../decisions/0107-code-mode-and-read-only-compute.md), [#192](https://github.com/kacperborowieckb/billy/issues/192)).
- **Browser:** reads and watchers ("tell me when the price drops") exist: a read is a read binding of a Script, and a watcher is a Trigger ([decision 0107](../decisions/0107-code-mode-and-read-only-compute.md)). Next, Billy finishes look-ups on public sites in a Browser Task, which clicks and filters and submits nothing ([decision 0129](../decisions/0129-the-browser-task-and-its-step-classes.md), [#1080](https://github.com/kacperborowieckb/billy/issues/1080)). Actions with Approval and logins come later.
- **A computer for each Owner:** a Linux machine in the cloud, and the base of the browser. Its first ability is a visible Chrome ([decision 0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md)). A shell and files come when a real use needs them.
- **More integrations:** more MCP Catalog servers, and servers that the Owner adds ([#252](https://github.com/kacperborowieckb/billy/issues/252)).
- **Hosted paid product:** accounts, billing, and onboarding for non-technical Owners.

## Non-goals

- A web app for Owners, with a sign-in, a list, or navigation. The web has the marketing site and single [Billy Pages](../areas/billy-pages.md) that the Owner opens from a card in the chat ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)).
- iMessage as a Channel. WhatsApp can come later as an optional adapter.
- Two-way sync with other services. Billy stores pointers to data that other services keep.
- A vector store as the main memory. Keyword search comes first, and similarity search is a second signal later.
