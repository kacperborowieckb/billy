# 0102: The gate decides from the value source, not from the Trust Level

Status: accepted

Partly superseded: [0105](0105-auto-review-has-two-jobs.md) replaces decision 5: no reviewer checks a Focus, and code keeps a Focus only when the Owner words hold it. It also changes the consequence that each `Lasting` call costs one review: an undo in words, a call with the Owner tap `BeforeEveryRun`, and a call that the source rule asks for get no card review.

Partly superseded: [0106](0106-file-intake.md) supersedes in part decision 1: the gate also reads whether the run got `untrusted` File text. It is true in code only when #658 is built.

Partly superseded: [0113](0113-standing-permission-over-typed-effects.md): a Grant covers a call in every kind of run, and in a run without Owner words an `Undoable` change runs with no tap up to the change limit, as in a message run of the Owner.

Partly superseded: [0127](0127-private-additions-need-no-tap.md) supersedes in part decision 3: a private addition that the Owner asked for is `Lasting` and runs with no tap.

Partly superseded: [0145](0145-an-undo-in-the-owners-own-words-needs-no-tap.md): an undo in words runs with no tap when the Turn has words that the Owner wrote and no outside text of its own.

Date: 2026-12-08

Issue [#690](https://github.com/kacperborowieckb/billy/issues/690), spec [#667](https://github.com/kacperborowieckb/billy/issues/667). The current rules are in [Approvals and trust](../areas/approvals-and-trust.md). Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0095](0095-routine-changes-in-the-owners-own-words.md): the "unexposed Owner words", and each rule that applies only when a run is `untrusted` because of its history. The Routine rules now apply by the Owner words of the Turn, in every Turn.
- [0029](archive/0029-untrusted-tool-results.md) and [0030](archive/0030-untrusted-context-of-a-turn.md): an `untrusted` Turn makes a change wait for Approval or review. The Trust Level no longer decides a call.
- [0039](archive/0039-auto-review.md): Auto-review runs a change that it allows. It now only refuses; the Owner taps.
- [0075](archive/0075-write-classes.md): the gate refuses a Standing Instruction only in an `untrusted` run. It now refuses one in every run.

## Decision

1. **No gate rule reads the Turn Trust Level.** The gate gets the Owner words of the Turn.
2. **A Standing Instruction** runs only when the Owner words hold each text that it stores. Else code refuses it.
3. **A `Lasting` call** waits for the Owner. Auto-review can turn it into a refusal and never runs it. A Side Session makes it a Proposal.
4. **An `AlwaysAsk` call** waits for the Owner, also a disconnect. The Owner tap `BeforeUntrustedRun` is gone.
5. **A Focus** of a follow-up is stored with no check when the Owner words hold it. Else the Focus check decides.
6. **The change limit** counts and stops only changes with an `Outside` value.
7. **Trust Level** stays for the stored form of a Turn, the markers, and the stored records. The code that runs a call, not the gate, marks stored work from it.

## The source rule

The source rule stops a call that sends data to a destination that gave none of the outside text. It needs one fact: did the run read outside text. The gate gets that fact as a boolean (`readOutsideText`), with the Source Connections. Spec #667 keeps the source rule, and the value source cannot replace this fact: a query that the model words itself is `Outside` in every chat, so a rule by value source would ask for most searches. So this one rule still depends on where the text of the run came from. No other rule does.

## Why

- One web search or one forward made the rest of a chat slower and less predictable, because the Turn stayed `untrusted`. The value source reads only the call at hand and the words of the Owner.
- A change that cannot be undone must not run from text that the model read. A tap is the one check that outside text cannot pass.
- A later run obeys a Standing Instruction, so only the words of the Owner can make one.

## Consequences

- In a normal chat, each `Lasting` call now waits for a tap: a send or another write of a service with no inverse, and an undo in words. The Undo button still runs at once.
- A fact or a task prompt that the model rewords is refused also in a normal chat. The model must use the words of the Owner.
- A Routine delete or confirm asks, and a correction runs only when code finds its values in the words, also in a normal chat.
- Each `Lasting` call costs one review.

## Considered options

- **Keep the earlier rules for a run with no outside text.** The gate would still read the Trust Level.
- **Run an undo in words with no tap.** It needs a rule of its own next to the five call classes.

## Review when

Grants let some `Lasting` calls run with no tap, or Owners often get a refusal for a fact in their own words.
