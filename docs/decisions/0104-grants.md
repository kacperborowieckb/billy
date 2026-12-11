# 0104: A Grant allows one send to one target with no tap

Status: accepted

Partly superseded: [0105](0105-auto-review-has-two-jobs.md) widens decision 3: a Grant also covers a call whose other values are text that the model wrote, when the Grant text job of Auto-review allows it.

Partly superseded: [0106](0106-file-intake.md): a Grant covers no call of a run that got `untrusted` File text, when #658 is built.

Partly superseded: [0113](0113-standing-permission-over-typed-effects.md) supersedes decisions 1, 3, and 4 in part and adds two sources to decision 2: a Grant is authority for one kind of `Undoable` or `Lasting` effect inside Grant bounds that the Reviewed Profile declares (`grantTarget` is one exact-value bound), it covers a call in every kind of run (in a run without Owner words only values that code can check count), and a call with a `deletion`, `payment`, or `permissionChange` mark has none. A covered call does not count toward the change limit.

Date: 2026-12-08

Issue [#692](https://github.com/kacperborowieckb/billy/issues/692), spec [#668](https://github.com/kacperborowieckb/billy/issues/668). The current rules are in [Approvals and trust](../areas/approvals-and-trust.md#grants). Terms follow [CONTEXT.md](../../CONTEXT.md).

It decides Standing Permission, which was not decided.

## Decision

1. **A Grant is authority for one kind of send to one target.** The kind is one tool of one MCP server with its `send` mark. The Reviewed Profile names the argument that holds the target (`grantTarget`).
2. **Only a button of the Owner makes a Grant.** The card of such a call has the button `Always for <target>`. The press approves the call and stores the Grant in one transaction, with a Journal Entry.
3. **A Grant covers a call only when each other deciding value is in the Owner words** of the run, in a run that can ask the Owner. Else the call waits as before.
4. **An `AlwaysAsk` call has no Grant.** A delete has none.
5. **A covered call is not under the source rule.** Its target is the one that the Owner allowed, and its other values are the Owner's words.

## Why

- Repeated cards for the same send make the Owner stop reading them.
- The check of the values keeps text from outside out of a send with no tap.
- The source rule stops data from outside on its way to another place. A covered call holds none.

## Consequences

- Text that the model wrote waits, unless the Grant text job of Auto-review allows it ([0105](0105-auto-review-has-two-jobs.md)).
- Text from outside can lead the model to send words of the Owner's own message to an allowed target. The Receipt line shows each such send.
- No Reviewed Profile of a real server names a `grantTarget` yet, so only the test server offers the button.
- A covered call runs at once. The Outbox of [#669](https://github.com/kacperborowieckb/billy/issues/669) adds a time to undo.

## Considered options

- **Let a Grant cover a whole tool.** One tap would then allow a send to anyone.
- **Keep the source rule for a covered call.** One forwarded message in the history would turn off each Grant for many Turns.

## Review when

A Reviewed Profile gets a first `grantTarget`, or the Outbox lands.
