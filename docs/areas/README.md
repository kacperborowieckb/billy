# Area docs

An area doc holds the rules that are true now for one product area. Read it before the decision records of the area. A record gives the reason for a choice; an area doc gives the result of all records together.

- A change of behavior updates its area doc in the same PR.
- Each rule has one place. A rule that a live record also states links to that record.
- The built status of a rule is in the same place as the rule. [CONTEXT.md](../../CONTEXT.md) and the other area docs link to that place and do not repeat the status. So a PR that builds a rule changes its status in one place.
- An area doc holds no history. Its short Why section names the main reasons and links to the records. The full reasons stay in the records and in the PRs.

| Area | Doc |
| --- | --- |
| Approvals, Trust Levels, the gate, Auto-review, Bounded values | [approvals-and-trust.md](approvals-and-trust.md) |
| MCP Connections, Owner Summaries, Server Questions, Web Search | [mcp-connections.md](mcp-connections.md) |
| Proposals and Choices | [proposals.md](proposals.md) |
| Receipts and undo | [receipts-and-undo.md](receipts-and-undo.md) |
| Schedules, the Brief, follow-ups, Proactive Messages, Outcomes, the Night Review | [schedules-and-proactivity.md](schedules-and-proactivity.md) |
| Goal Plans: the plan for each goal, its lines in the Brief, the question about a reached goal, the three Quiet Looks, the Goal Job, the Planned Jobs, the suggested watch, what Billy learns from its help, and the back-off | [goals.md](goals.md) |
| Routines, Trackers, Check-ins, Metrics | [routines.md](routines.md) |
| Code mode: Scripts, the Script runner, snapshot reads | [code-mode.md](code-mode.md) |
| Background Jobs: Job Turns, job trust, waits, limits | [background-jobs.md](background-jobs.md) |
| The Pause of own work: the one control that stops all work that Billy starts, and the reason that each wake gives | [own-work.md](own-work.md) |
| Work Log: what repeated work did and found, Findings, reads of a record, Forget | [work-log.md](work-log.md) |
| Triggers: watches, wakes, Fire keys, fires | [triggers.md](triggers.md) |
| The browser: the Browser Task, the Browser Engine, looks and steps, the Owner Computer | [browser.md](browser.md) |
| Billy Pages: the renderer and its sandbox, the page store and its sources, the card, and the open route | [billy-pages.md](billy-pages.md) |
| Turns, Delivery, the Conversation, Compaction, the Summary | [conversation-and-turns.md](conversation-and-turns.md) |
| Core Identity, Identity Presets, voice card, Detail Level, texting voice, Learned Style Rules | [identity-and-voice.md](identity-and-voice.md) |
| Contact Details: the exact name, email address, phone number, and postal address of the Owner, and the mask of their values | [contact-details.md](contact-details.md) |
| The storage manifest, Forget, and the Journal field marks | [storage-and-forget.md](storage-and-forget.md) |
| Invites: how an Instance gets its first Owner, and how the Operator adds a friend as a new Owner, removes them, and deletes their data | [invites.md](invites.md) |
| Self-hosting: the launcher `./billy`, the names of an Instance, its setup, its update, and its delete | [self-hosting.md](self-hosting.md) |
| The Mobile Channel: Pairing, Devices, the device socket | [mobile-channel.md](mobile-channel.md) |

The [decision records](../decisions/README.md) that stay live hold choices of stack, stores, and process. Archived records in [../decisions/archive](../decisions/archive/) keep the full history and reasons. Read them only for a reason that an area doc does not give.
