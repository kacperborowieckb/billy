# 0103: The gate has no rule for one tool

Status: accepted

Partly superseded: [0105](0105-auto-review-has-two-jobs.md) replaces decision 3: a follow-up of a Side Session keeps no Focus, because it has no Owner words.

Date: 2026-12-08

Issue [#691](https://github.com/kacperborowieckb/billy/issues/691), spec [#667](https://github.com/kacperborowieckb/billy/issues/667). The current rules are in [Approvals and trust](../areas/approvals-and-trust.md). Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes these rules. All other rules of the named records stay in force.

- [0095](0095-routine-changes-in-the-owners-own-words.md): the gate rules of a Routine change. The outcomes of its cases stay.
- [0028](archive/0028-approval-requests-in-telegram.md): the gate rule for a new Note. The Note still runs and is stored `untrusted`.
- [0076](archive/0076-style-writer.md): the gate rule for `learn_style`.
- [0072](archive/0072-prompt-origin-and-agent-run-tools.md) and [0077](archive/0077-follow-up-focus.md): a Side Session stores a follow-up with the template alone and no review.

## Decision

1. **A call with no deciding value is not `Outside`.** `learn_style` takes no input. A `capture_note` of a new Note with no link in a Turn with no Owner words keeps the message that the Owner sent. A Routine log in such a Turn writes only drafts. These declare no deciding value, so they run with no Receipt line and do not count.
2. **A tool says which values a change needs from the Owner words.** The gate checks them with the value source. `change_routine` uses this. Its delete and confirm have the Owner tap `BeforeEveryRun`.
3. **A follow-up of a Side Session gets the Focus check**, like each other follow-up. The code-written input rule is gone.

## Why

- Each exception was a gate branch for one tool. A declaration of values is one rule that each tool can use.
- The Owner sent the forwarded message to Billy, so a Receipt line for the Note of it says nothing new, and a limit on such Notes stops a plain request.
- A Routine change with outside values must still wait for a tap when the Owner did not write in the Turn.

## Consequences

- A Side Session can store a Focus that the Focus check allows. Each such review costs tokens.
- A `set_schedule` call of a Side Session that is no follow-up is no longer turned into the template: a Reminder runs with a Receipt line, and a Scheduled Task is refused.

## Considered options

- **Give a forwarded Note a Receipt line.** The fourth forwarded Note of one run would then stop at the change limit.

## Review when

Another tool needs a rule that deciding values cannot say.
