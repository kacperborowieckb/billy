# 0169: The first look is a read-only run that answers the Connect tap

Status: accepted

Date: 2026-12-28

Issue [#1290](https://github.com/kacperborowieckb/billy/issues/1290), part of the spec [#1286](https://github.com/kacperborowieckb/billy/issues/1286). The current rules are in [MCP Connections](../areas/mcp-connections.md#the-first-look).

## Decision

1. **The first connect of a service sets one one-time Schedule** with the action `FirstLook`, in the transaction that writes `McpConnectionAdded`. The Owner agreed with the Connect tap, because the text of the button message says that Billy takes a first look. So the Schedule has `setBy: owner`, and Quiet Hours, the Send Budget, and the Pause of own work do not hold it. The Owner Cost Limit holds it.
2. **Services that connect close together share one look.** The look starts 30 seconds after the last connect (`firstLookGatherMillis`). A connect in that time adds its service to the same Schedule and moves its time. A connect while the look runs stops the running look before it sends, and one new look reads all of them.
3. **The run is a Side Session with the model task `scheduled_task`**, so no Instance needs a new model route. Its declared facts give it reads of connected services and one Proposal, and no other tool.
4. **Code tells a failed read.** When no read of a service succeeded, code adds the sentence that names the service. The model gets the instruction to say nothing about it.
5. **No text of the service enters the main Conversation.** The Write-back is a fixed sentence of code with the trust `owner`. The report is a File with the origin `first_look` and the trust `untrusted`. A later Turn that reads it with `read_file` becomes `untrusted` by the usual rule. The open Approvals section names a Proposal of the look only by its id.
6. **The look starts with no outside text.** Its Run block quotes only recent chat messages with no outside text and lists only open Proposals with none, and an `untrusted` Routine is left out. Else a forward, or an open Proposal of the Brief, would stop each read with a free-text argument.
7. **`FirstLookEnded` is the one end of a look.** This Journal Entry holds the services and the outcome: `reported`, `failed`, `not_delivered`, `cost_limit`, or `no_service_left`. A service with this entry gets no second look.

## Reasons

- An Owner who connects a service sees a first result at once, with no request.
- A Schedule already survives a restart, runs one time, and does not repeat a sent message. A new kind of run would need these again.
- Without point 5, the first Turn after the setup would start `untrusted`, so each change that the Owner then asks for could need a tap. The spec permits no new trust rule. This decision adds none: it only keeps outside text out of the Turn.

## Rejected options

- **A Background Job.** It sends its own start and end messages, has a larger budget, and its result can wait for the end of Quiet Hours.
- **A look in the callback of the sign-in.** A model call would hold the sign-in, and two services would give two messages.
- **The report as an `untrusted` Write-back.** It makes the next Turns `untrusted`.
- **One look for each service.** Two connects would give up to four things in two messages.

## Known limits

- `reported` also covers a report that says that each read failed.
- After a stop between the send and the end of a look, `FirstLookEnded` can say `reported` for the line about the cost limit, and can name a service that connected in between.
- The look can offer a change that an open Proposal with outside text already holds, because it does not see that Proposal.
- A service that needs a new sign-in within the 30 seconds gets no look and no message about it.
- When some reads of a service succeed and a later one fails, code adds no sentence about it.
- The two-thing limit is an instruction to the model. The limit of one Proposal is in code.
- When the Owner connects two services more than 30 seconds apart, and the first report was sent, the second service gets its own report.
- When a second service joins a running look, the finished model calls of the first run are paid again.
- After "What did you find?", Billy reads the report File first, so that Turn is `untrusted`. After a tap on the Proposal, the usual rules of an answered Proposal apply.
- The usage of the look counts under the model task `scheduled_task`.

## Review

Look at this again when the reports are often empty or wrong, or when Owners do not use the offered next step.

## Rollback

Before a rollback, complete each active Schedule with the action `first_look` and set the origin `first_look` of Files to `background_job`, because the earlier code refuses both values. Earlier code also refuses the Journal Entry `FirstLookEnded`.
