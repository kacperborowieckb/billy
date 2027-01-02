# 0179: Feedback shares its runs with the Operator

Status: accepted

Date: 2027-01-02

The repository owner asked for it on 2027-01-02. The mark **(chosen in this record)** shows a rule that the owner did not name. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Conversation and Turns](../areas/conversation-and-turns.md#feedback).

It supersedes rule 2 of [0173](0173-the-operator-reads-the-content-of-their-own-runs-in-billy-lab.md) for the runs that are attached to a Feedback. Each other run of an Owner who joined with an Invite stays closed.

## Decision

1. **An Owner sends Feedback with `/feedback`** and says what was wrong and what would be better. Code handles it with no model call, so it also works when the model fails.
2. **The run that the Feedback is about and the work before it are attached.** A reply to a message names the run. A reply to a message of a job names the job. Without a reply, it is the newest run. At most four pieces of work are attached, and all Job Turns of one Background Job are one piece (chosen in this record).
3. **The Operator reads the Feedback of each Owner with the full content of the attached runs**, also of an Owner who joined with an Invite. A run that an attached Event starts after the Feedback stays closed. The repository owner decided this for the invited tester, with no extra tap.
4. **Billy says who can read it** in the question or, when the command has its words, in the confirmation, and in the data notice before the connection of a service with private text (chosen in this record).
5. **An attached run stays until the Operator closes the Feedback** (chosen in this record). It is the Trace itself and not a copy, so a Forget reaches it. A Forget that deletes an attached Trace deletes the Feedback too, because its words can repeat the forgotten text.
6. **The words stay out of the Conversation, the Inbox, and the Display transcript** (chosen in this record). These keep only `/feedback`. So the words change no later reply and no Night Review, and they are in one place.

## Reasons

- A comment with no run does not show the cause. A run with no comment does not show what the Owner wanted.
- A note that the Owner must copy to another place is not sent. The chat is where the error is.
- The repository is public, so the content cannot go to an issue.

## Rejected options

- **A GitHub issue for each Feedback.** The repository is public, and the runs hold private chat.
- **A tool of the model.** It fails together with the model, it can misread a complaint, and it costs a request.
- **Open all runs of an invited Owner.** The Feedback needs only its own runs.
- **A frozen copy of the runs.** A Forget would have to find text in one more store, and a long request can pass the row limit of SQLite.

## Known limits

- Code looks at the newest 50 Traces, so a job with more Job Turns than that is attached without its oldest ones.
- An attached request holds the chat that the model saw, which is more than the four pieces of work.
- A voice message is not Feedback. It goes to Billy as a normal message.
- A Moment that the Operator keeps in the view Try is a file on their machine. A Forget does not reach it ([0175](0175-a-try-runs-no-tool.md)).

## Review when

- An Owner who is not a tester joins with an Invite. Decide then if each Feedback needs a tap.

## Rollback

Remove the command, the two routes, and the view. An older version ignores the table `feedback`, and its retention step deletes the attached Traces after 30 days.
