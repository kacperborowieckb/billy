# 0062: Each local change can be an action

Status: superseded by [0083](0083-proposals-and-choices.md)

Partly superseded: [0065](0065-side-sessions-offer-choices.md) changes "Context of a tap": a Side Session resolves each action with the tool of a tap.

Partly superseded: [0068](0068-billy-identity.md) adds a change of the Identity Preset to "Undoable calls".

Partly superseded: [0069](0069-short-action-forms.md) changes "Schema of an action": the schema holds one short input form for each action tool, which code derives from its input schema.

Partly superseded: [0075](0075-write-classes.md) changes "Undoable calls": the gate also reads the declaration.

Date: 2026-11-30

Partly superseded: [0064](0064-service-calls-as-actions.md) changes "Action tools": a call of a connected service can be an action.

Issue [#398](https://github.com/kacperborowieckb/billy/issues/398), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0058](0058-choice-proposals.md), [0059](0059-choice-menus.md), [0060](0060-choice-with-several-actions.md), and [0061](0061-auto-review-of-choices.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0058](0058-choice-proposals.md), "Decision", "The tool": only `close_open_loop` can be an action.
- [0058](0058-choice-proposals.md), "Decision", "Quick actions": the close of an Open Loop is the only undoable call.

## Decision

- **Action tools.** Each local tool of an Owner message Turn is an action tool: each tool that calls code, but not `call_mcp_tool`. Code takes the list from the tool set, so a new tool needs no second list. A call is an action when its Risk Class for the input is `change` or `needsApproval`. The schema of `make_proposal` shows each action tool that can have such a call.
- **Schema of an action.** Code derives it from the input schema of the tool and removes the array size keywords, so the rule of 0058 stays: no `oneOf`, `$ref`, or array size keyword. The decoder of the tool enforces the limits.
- **Action line.** A tool can give a second code line for an action when the line of its Approval does not show each value. The line of `update_note` names the Notes that it links and unlinks. The line of `set_schedule` names its Note and its Open Loops, and says when it sets a follow-up. A mute of a kind that names no kind takes the kind of the Open Loops at the tap, and its line says so. The Approval line of a direct call does not change.
- **Undoable calls.** Close an Open Loop, set a new Schedule, mute or unmute proactive messages, and change the Quiet Hours or the Budget. No other call is undoable.
- **Context of a tap.** Code resolves each action with the tool of the drafting Turn. A tap uses the Owner message Burst of the same origin. So a call that has no context for a tap, such as a new Note with no Owner message, is refused at the draft with the reason of its tool.
- **Trust of a tap.** An action of an `untrusted` Proposal marks its work as the same direct call of an `untrusted` Turn does. So a new Note with no linked Notes is stored as Untrusted Content, and a tap never makes outside text the text of the Owner.
- **A tap on a changed state.** The tool resolves the stored input again. When it cannot run, the action fails with the reason and changes nothing.
- **A repeat after a tap.** `set_schedule` and `capture_note` write one record for a request of one Event. After a tap, an earlier record counts as done only when it still matches the line: the Schedule is active with the same Action and due time or rule, or the Note has the same text and the link, Open Loop, and links that the line names. Else the action fails and changes nothing. This also covers an Approve of a direct call. A direct call without a tap does not change.
- **Disconnect.** When a Connection is removed, each pending Pending Approval that names it expires, also a Proposal when one of its actions names it.

## Why

The Owner expects a button for each change that Billy can offer. One list and one tool definition for a direct call and for an action keep the two paths equal. A longer line for a direct call could make code refuse an Approval that fits today, so only an action gets the longer line.

## Rejected options

- **A hand list of action tools.** A new tool would stay without a button until a second change.
- **One longer line for both paths.** It changes what a direct call can do.
- **A compare of the line at the tap.** An action that follows another action of the same Choice can have a line that the first one changed.

## Known limits

- Removed by [#417](https://github.com/kacperborowieckb/billy/issues/417): before the first action of a tap runs, code compares the Target Fingerprint of every action with the data at the tap, and runs nothing when one changed ([proposals.md](../../areas/proposals.md)).
- When an action of a Proposal sends data outside, such as a disconnect, each action of its run records its result after its work (0060, "Run"). A reset between the two gives `unconfirmed`.
- A due time in a line is a local time. A tap reads it in the time zone of the Owner at the tap, as an Approve of a direct call does.
- No real model run checked the schema with all action tools, or its size.

## Rollback

No new stored format. A version of 0058 to 0061 can run a stored action of each local tool, because it takes the tools of a tap from the same tool set. It does not expire a Proposal when a Connection is removed. A tap of a stored disconnect then fails while the service is not connected. When the Owner connected the service again before the Proposal expired, the tap disconnects the new Connection. An old offer of a new Note from a Turn with outside text runs without the mark of outside text.

## Revisit if

- A real model run shows that the provider rejects or misreads the action schema.
- The schema of `make_proposal` makes the prompt too large.
- A line and its run differ in normal use.
