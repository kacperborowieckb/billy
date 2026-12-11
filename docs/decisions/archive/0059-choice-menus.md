# 0059: A Proposal is a menu of up to five Choices

Status: superseded by [0083](0083-proposals-and-choices.md)

Partly superseded: [0061](0061-auto-review-of-choices.md) changes "One refusal": a refusal of the reviewer removes only its Choice.

Date: 2026-11-30

Partly superseded: [0060](0060-choice-with-several-actions.md) changes "A Choice has at most one action": a Choice has at most 10 ordered actions.

Issue [#396](https://github.com/kacperborowieckb/billy/issues/396), spec [#392](https://github.com/kacperborowieckb/billy/issues/392). This record extends [0058](0058-choice-proposals.md).

It supersedes this rule. All other rules of 0058 stay in force.

- [0058](0058-choice-proposals.md), "The tool": `make_proposal` accepts one Choice with one action. It now accepts one to five Choices. A Choice has at most one action.

## Decision

- **Choices.** A Proposal has one to five Choices, and at least one of them has an action. At most one Choice has no action. It is the "no" answer of the Proposal. Code adds no "no" button to a Proposal with two or more Choices.
- **Names.** Two names of a Proposal differ after cleaning, also when only the case or the Unicode compatibility form differs. A name cannot look like a button that code adds: Approve, Reject, Details, or Decline. Code compares only the letters, so a number, a space, an accent, or a symbol does not make a name differ. A word of a name cannot mix Latin letters with Armenian, Cherokee, Coptic, Cyrillic, or Greek letters, which can look the same.
- **Code lines.** Code writes the line "Nothing runs" under the name of a Choice with no action, so each name has a line and no line of another Choice reads as its own.
- **One refusal.** One refused Choice, name, or action refuses the whole call, and code stores nothing.
- **Answer.** A tap answers the whole Proposal. The Conversation line names the selected Choice. For an `untrusted` Proposal it holds no name, so it gives the number of the Choice.
- **Open items.** An answered Proposal is not open, so the open items of the Summary do not list it ([0035](0035-summary-open-items.md)). The Conversation line holds its answer.

## Why

The Owner often has more than one good answer, for example "I did it" or "Drop it". One tap on a button with its own name is quicker than a typed answer. The Owner trusts the buttons that code adds, so a name of Billy must not look like one of them.

## Rejected options

- **A "no" button that code adds.** It is useless in many menus, and Billy knows when it helps.
- **A cut or a number on a name that is too long or double**, as for a Server Question. Billy writes the name and can write it again, so code refuses the call.
- **A table of letters that look the same.** It is never complete. The rule of one alphabet in a word needs no table. It does not find a whole word of another alphabet, or two Latin letters that look the same, for example a capital I and a small L. The code lines and the tap stay the protection.

## Rollback

No new stored format. A version of [0058](0058-choice-proposals.md) can answer a stored Proposal with several Choices, also a Choice with no action. When it edits the message, it writes no "Nothing runs" line under such a Choice. For an `untrusted` Proposal, its Conversation line says that the Owner selected a Choice and does not give the number.

## Revisit if

- A real model run shows that Billy often gives names that code refuses.
- A name that looks like a button of code reaches an Owner.
