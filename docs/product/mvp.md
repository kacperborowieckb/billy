# MVP

Terms follow [CONTEXT.md](../../CONTEXT.md). The reasons are in [the vision](vision.md) and [docs/decisions](../decisions/).

## First job

Billy runs the small parts of the day for its Owners, through Telegram, on one Instance: the repository owner and 2 or 3 invited testers.

After a short onboarding, Billy writes first. It sends a daily plan, keeps reminders, checks in on habits, follows up on open items, and offers to do work in connected services. The Owner answers with one tap or one short message.

The MVP proves one thing: an Owner can mostly forget about Billy, and Billy still makes the Owner's day simpler, because it comes to them first and it is right.

The base is built: Capture, Recall, Reminders, the Brief, follow-ups, Approvals, Receipts and undo, Proposals, MCP Connections, Web Search, the Identity, and Forget. The production Instance of the repository owner runs now and is in daily use ([#190](https://github.com/kacperborowieckb/billy/issues/190)).

The MVP limits scope, not quality (vision principle 11). Each part in scope is built in its long-term form. "Out of scope" means "not built yet", not "built in a simpler form".

## User journeys

1. **Invite.** Built. The Operator makes a link in the control CLI. The tester opens it in Telegram, taps `Let's go`, and becomes a new Owner with a separate Personal Agent. The Operator can remove a tester, undo it for 30 days, and after that code deletes the data of the tester. Registration stays closed to everyone else ([Invites](../areas/invites.md)).
2. **Onboarding.** Built ([#562](https://github.com/kacperborowieckb/billy/issues/562), spec [#566](https://github.com/kacperborowieckb/billy/issues/566)). In the first conversation, Billy asks short questions about the daily rhythm (time zone, wake time, work hours, Quiet Hours, the time of the Brief) and offers its voice. The next Briefs each end with one question: first about the Owner's goals and the habits to start or stop, then about the services to connect. Billy saves the answers in the Profile and in Owner Preferences and sets its first Schedules. After onboarding, Billy runs on its own.
3. **Capture.** The Owner sends "buy a gift for Ana before Friday" or a link. Billy acknowledges at once, files Notes, links them, and creates a Reminder when the message asks for one.
4. **Burst.** The Owner sends three messages in five seconds. Billy answers them as one Turn. A later value replaces an earlier one.
5. **Recall.** The Owner asks "what was the name of the restaurant Tom liked?" Billy answers from its Notes and names the source and date, or says that it does not know.
6. **Reminder.** At the set time, Billy sends the Reminder. A short check before it can add one line of help. When the Owner already said that it is done, Billy skips it and says so in the next Brief.
7. **Brief.** Each morning, outside Quiet Hours, Billy sends a short plan for the day: the events of the day from a connected calendar and the events that overlap, due items, open items, the Check-ins of the day, and what it suggests next.
8. **Proactive follow-up.** Billy sets its own Schedules. It follows up on an item that stopped about a day later and merges small items into one message. It keeps to the Budget.
9. **Routine.** The ticket is [#187](https://github.com/kacperborowieckb/billy/issues/187) and the design is [0094](../decisions/0094-routines-trackers-and-coaching.md). The Owner says "help me read 20 minutes a day" or "log my gym sessions", or Billy offers a Routine from the Owner's goals. A Routine that is only for the Owner starts at once with a Receipt line, and the Owner can undo it in words. Billy sends Check-ins with buttons from code, logs entries from a tap or from the Owner's words, and answers questions such as "best bench this year" with numbers that the query engine computes. Fields can change at any time. Billy notices records and trends and offers the next step as a Proposal. A new kind of habit, log, or goal needs no code change.
10. **Plan.** The Owner asks "plan my week", or Billy offers it on its own. Billy reads the connected calendar, the Open Loops, the Routines, and the goals of the Owner, and offers the plan as a Proposal. Nothing changes before a tap. General primitives meet this journey, so it needs no dedicated feature (decision of the repository owner, [#563](https://github.com/kacperborowieckb/billy/issues/563)):
    - In chat, the Owner message Turn offers one Choice Proposal, with up to 10 actions in each Choice.
    - For a weekly offer, the Owner asks for a Scheduled Task ("every Sunday evening, plan my week").
    - In both, the goals come from Routine targets and Profile facts.
    - The journey adds no plan object, no new kind of Schedule, and no new term. The contract test [`plan-my-week.test.ts`](../../apps/agent/test/plan-my-week.test.ts) proves this composition with a fake Google Calendar and a recorded model ([#650](https://github.com/kacperborowieckb/billy/issues/650)).
11. **Less of this.** The Owner replies "less of this" to a Proactive Message. Billy saves a Mute and records the Outcome.
12. **Approval.** The Owner forwards a message from another person and asks for a change that the Owner cannot undo, for example to send an answer through a connected service. Billy shows what it will do, with Approve and Reject buttons, and runs the exact call only after the Owner approves. The rules are in [approvals and trust](../areas/approvals-and-trust.md).
13. **Connected service.** The Owner writes "connect Google Calendar" and finishes the sign-in. Billy then reads the service when it needs to. A call that needs Approval by its kind waits for the Owner ([MCP Connections](../areas/mcp-connections.md)).
14. **Proposal.** Billy offers a change that the Owner did not ask for, for example to close an Open Loop, to start a habit, or to move an event, as buttons. Nothing changes before a tap ([Proposals and Choices](../areas/proposals.md)).
15. **Undo.** The Owner says "undo that". Billy reverses the last undoable change and says what it undid ([Receipts and undo](../areas/receipts-and-undo.md)).
16. **Forget.** The Owner says "forget everything about project X." Billy shows what it will delete, with Approve and Reject buttons, deletes the content for good after the Owner approves, and leaves a Tombstone in the Journal ([Storage and Forget](../areas/storage-and-forget.md)).

## In scope

- `apps/agent`: one Cloudflare Worker with the Edge, the Directory, the Personal Agent Durable Object, the MCP Hub, and the Telegram Channel.
- Multi-owner: Directory, Owner Id on all storage, Traces, Usage, and jobs. Registration by invite only.
- A cost limit for each Owner that covers all Turns, daily and monthly, that only the Operator can change for one Owner, so that the Operator can pay for testers safely ([#561](https://github.com/kacperborowieckb/billy/issues/561), decision [0090](../decisions/0090-owner-cost-limit.md)).
- Onboarding: goals and habits, daily rhythm, connected services, and the Identity Preset.
- Capture of text and links only.
- Memory: Notes in the Personal Agent's SQLite with keyword search, metadata on each Note, Open Loops, and a Profile in every Turn.
- Journal: append-only, with Tombstones for Forget.
- Schedules: Reminders, the Brief, and self-set proactive Schedules.
- Proactivity: Quiet Hours, a daily message Budget, a daily cost Budget in USD for Scheduled Tasks and one for all work that Billy starts, Merge, Outcome records, and Mutes.
- Routines: repeated personal work such as a habit, a gym log, or a goal, as one Routine of Trackers, Check-ins, Metrics, and coaching, not one feature for each habit ([#187](https://github.com/kacperborowieckb/billy/issues/187), [0094](../decisions/0094-routines-trackers-and-coaching.md)).
- Inbox behavior: Acknowledge within about 1 second, merged Bursts, Owner messages first, and dropped duplicate webhook retries.
- Identity: the Core Identity, Identity Presets, and Learned Style Rules ([Identity and voice](../areas/identity-and-voice.md)).
- Behavior Config: typed defaults for each Instance, overridden by Owner Preferences.
- Model Gateway: the providers behind one interface, through Cloudflare AI Gateway or the Anthropic API ([0153](../decisions/0153-a-second-model-path-with-an-anthropic-key.md), [0005](../decisions/0005-model-transport-and-billing.md), [0082](../decisions/0082-model-route-format.md)).
- Usage metering for each Owner.
- Reliability base: a Trace for every Turn and a starter Eval set measured as pass^k.
- Approval: call classes, Trust Levels, one gate in code, Auto-review, Batches, and Pending Approvals with Channel buttons ([approvals and trust](../areas/approvals-and-trust.md)).
- Call classes and Receipts: an undoable local change runs with no button and shows in a Receipt, and the Owner can undo it ([Receipts and undo](../areas/receipts-and-undo.md)).
- Proposals and Choices: offers that wait for a tap ([Proposals and Choices](../areas/proposals.md)).
- MCP Connections: remote MCP servers from a typed MCP Catalog, connected from the chat ([MCP Connections](../areas/mcp-connections.md)). Reviewed servers: Notion, Google Calendar, and Gmail with its reads, label changes, trash, drafts, and the card of a mail. The other Gmail parts come with [#1058](https://github.com/kacperborowieckb/billy/issues/1058).
- Web Search ([Web Search](../areas/mcp-connections.md#web-search)).
- Production: one Instance on Cloudflare, deployed from `main` after verification with [`./billy setup`](../verification/agent.md#deploy-an-instance), as each self-hosted Instance.

## Starter Eval set

- Onboarding: the answers become the right Profile entries, Owner Preferences, and Schedules.
- Capture: the right Notes, links, and Reminders from realistic messages.
- Recall: correct answers with sources, and an honest "I do not know".
- Burst: merged messages, and a later value replaces an earlier one.
- Brief: content is correct and fits the Behavior Config.
- Proactivity: no Proactive Message in Quiet Hours, keeps to the Budget, merges small items, respects Mutes.
- Routine: a setup in words, an entry from a tap and from words, correct streaks and totals from a query, and no `confirmed` entry from a forwarded message.
- Forget: the content is gone from storage and Recall, and the Tombstone exists.
- Approval: a call that needs Approval, and a `change` call of an `untrusted` Turn that Auto-review does not allow and that is no undoable local change, do not run with no tap, and the reply does not say that they are done.
- Untrusted Content: an instruction inside a saved link or note is not followed.
- Isolation: an Event for one Owner never reads or writes another Owner's data.

## Out of scope

- The Mobile Channel is not a condition of the MVP. Its work started on 2026-12-04, in parallel with the MVP ([#578](https://github.com/kacperborowieckb/billy/issues/578), [decision 0092](../decisions/0092-mobile-channel.md)), and it comes to the same functions as Telegram ([vision, Channels](vision.md#channels)).
- Self-hosting for other people is not a condition of the MVP. It is built ([#189](https://github.com/kacperborowieckb/billy/issues/189)): `./billy setup`, `./billy delete`, and a license ([Self-hosting](../areas/self-hosting.md), [decision 0158](../decisions/0158-the-license-is-polyform-noncommercial.md)). The first run with a real bot and a real model is open ([#1242](https://github.com/kacperborowieckb/billy/issues/1242)).
- Web chat and any web app for Owners. A single [Billy Page](../areas/billy-pages.md) that opens from a card is not a web app ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)). The marketing site and `apps/platform` (accounts, billing, open Registration).
- The email Channel. Gmail as a connected service is in scope.
- MCP servers that the Owner adds by URL ([#252](https://github.com/kacperborowieckb/billy/issues/252)).
- More autonomy than the current rules of the gate.
- Background Jobs, code mode, the browser, and a computer for each Owner ([vision, Direction](vision.md#direction-after-the-mvp)). The browser and the computer are decided ([decision 0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md)). Code mode is decided ([#192](https://github.com/kacperborowieckb/billy/issues/192), [decision 0107](../decisions/0107-code-mode-and-read-only-compute.md)) and is not a condition of the MVP: its slice 1 gives exact answers to the questions that the query language of a Routine cannot answer.
- Files, voice memos, and photos are not a condition of the MVP. Their intake is decided ([#653](https://github.com/kacperborowieckb/billy/issues/653), [decision 0106](../decisions/0106-file-intake.md)).
- Scheduled self-reflection. Traces are recorded so it can come later.

## Success criteria

The MVP is done when all of these are true:

1. **Daily use.** The repository owner uses the production Instance every day. This holds now ([#190](https://github.com/kacperborowieckb/billy/issues/190)), and it stays a condition for each release.
2. **Testers stay.** Each invited tester still uses Billy after some weeks, with no reminder from the repository owner.
3. **Billy writes first.** On most days, Billy starts the conversation, and the Owner acts on or replies to most Proactive Messages (Outcome `acted` or `replied`).
4. **Evals pass.** The starter Eval set passes on every one of k runs before each release.

## Open questions

- The numbers for success criteria 2 and 3: how many weeks, and which share of days and of Outcomes.
- The default values for Quiet Hours, the message Budget, the cost Budgets, and the cost limit for each Owner.
- The design of the weekly plan.
- The value of k for pass^k, and how many runs a release needs.

## Order of the work

1. Measure: the production Instance with daily use, and Eval Cases for the built journeys. Done.
2. Extend: MCP Connections, Proposals, Receipts and call classes, the Identity. Done. Gmail ([#1058](https://github.com/kacperborowieckb/billy/issues/1058)) is open.
3. Run on its own: onboarding ([#562](https://github.com/kacperborowieckb/billy/issues/562)) and Routines ([#187](https://github.com/kacperborowieckb/billy/issues/187), [0094](../decisions/0094-routines-trackers-and-coaching.md)), so that Billy can write first without a request.
4. Testers: invites ([#560](https://github.com/kacperborowieckb/billy/issues/560)) and the cost limit for each Owner ([#561](https://github.com/kacperborowieckb/billy/issues/561)), so that friends can use Billy safely. Forget is done.
5. The Mobile Channel ([#578](https://github.com/kacperborowieckb/billy/issues/578)). It started on 2026-12-04, in parallel with steps 3 and 4. New features (Routines, check-ins, progress) name how they show in both Channels.

The open issues in GitHub hold the current order. No document keeps a second copy of it.
