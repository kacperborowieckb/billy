# 0095: A Routine change in the Owner's own words runs with no card, also after untrusted history

Status: accepted

Date: 2026-12-07

Issue [#645](https://github.com/kacperborowieckb/billy/issues/645), spec [#187](https://github.com/kacperborowieckb/billy/issues/187). The repository owner tested Routines in a real chat on 2026-12-07 and asked for no tap where the only reach is the Owner's own records and messages. The current rules are in the [Routines](../areas/routines.md#owner-words) and [Approvals and trust](../areas/approvals-and-trust.md) area docs. Terms follow [CONTEXT.md](../../CONTEXT.md).

It supersedes these rules. All other rules of the named record stay in force.

- [0094](0094-routines-trackers-and-coaching.md), section 4: "`confirmed` comes only from code: from a frozen Check-in tap, or from a parse of the Owner's own words in an `owner` Turn". A parse of the Owner's own words in a Turn that is `untrusted` only because of its history also gives `confirmed`, for each entry whose values code finds in the words.
- [0094](0094-routines-trackers-and-coaching.md), section 4: "Forwarded text, tool text, and each value of an `untrusted` Turn make a `draft`." An entry of such a Turn whose values are all in the Owner's words is the exception.
- [0094](0094-routines-trackers-and-coaching.md), section 5: "it was set up or changed in an `owner` Turn". It is now "in a Turn with Owner words", and an `untrusted` history does not remove them. A call with no Owner words needs the card also in an `owner` Turn.
- [0094](0094-routines-trackers-and-coaching.md), section 5: the Manifest card shows the full manifest. The card is now one line with [Start] [Details] [No], and [Details] shows the full manifest.
- [0094](0094-routines-trackers-and-coaching.md), section 7: "Each other op of `change_routine` is the write class `routine_change`. It always asks the Owner". In a Turn with Owner words, setup, change, pause, hold, resume, and coaching run at once, and a correction runs when code finds its values in the words.

## Facts that the decision uses

- `historyTrustLevel` makes the whole Turn `untrusted` when any uncompacted row of the Conversation is `untrusted`. One untrusted row (for example a Note that Billy could not read) makes each later Owner message an `untrusted` Turn until compaction.
- In that chat, "ok, let's track those workouts" showed the full card and waited for a tap, and each log in the Owner's own words became a `draft` with "Log this?".
- After the tap, code wrote the card status "Approved, done". In the next Turn the model got "Approval for ...: approved, done", took it as its own words, and apologized for it.
- No Routine uses a Connection or sends to another person yet. Each Routine reaches only the Owner's records and sends Check-ins to the Owner through the proactive gate and the send Budget.

## Decision

1. **Owner words.** A Turn has Owner words when it answers a Burst of the Owner's own messages (none forwarded), its inputs and Turn Context Block hold no Untrusted Content, and no tool of the Turn has read Untrusted Content. An untrusted row of the Conversation or the flag of an open `untrusted` Pending Approval does not remove them. A marker in the Turn Context Block does. A Proactive Turn, a Scheduled Task, and the reply after a tap have none.
2. **No card for a Routine that only affects the Owner.** In a Turn with Owner words, `set_up`, `change`, `pause`, `hold`, `resume`, and `coaching` of a Routine with no Connection and no send to another person run at once, also when the run is `untrusted` because of its history. Each one that runs with no tap gets a `saved` Receipt item and an undo in words: `DeleteRoutine` for a setup, `RestoreRoutine` (a new version that holds the earlier manifest, name, and Tracker fields) for a change, pause, hold, or resume, and `RestoreCoaching` for a coaching op. Code stores the Routine with the Trust Level `owner` when it finds each label that the call writes in the text of the Owner's message: the name, and the key, choice options, and unit (other than a known unit) of each new field, or the new name, new fields, and new labels of a change. The reason: those labels come from the Owner, not from untrusted text, so later Turns can read them with no marker. A pause, hold, resume, or coaching op writes no label. When a label is not in the words, the Routine is `untrusted`, and its labels reach the model inside the Untrusted Content marker, also in the `saved` line of the tool result; the Owner sees the line with no marker. An `untrusted` Routine stays `untrusted` after a later change, except a rename in the Owner's words of a habit whose name is its only written label (its only field is `done`), because the rename replaces the only untrusted label. (Amended on 2026-12-07 by the owner's decision "Fix first": an `untrusted` label in the Owner Context Block made each later Turn `untrusted` while the Routine existed.)
3. **Logs, corrections, and deletes in the Owner's words.** In such a run, a `log` entry is `confirmed` with the Trust Level `owner` when code finds each of its values in the text of the Owner's message (the same number in the same unit, or a number in another known unit of its kind within 0.5%, with unit forms such as "5k" for 5 km; done and skip words; choice labels; texts; and times). A log in a Turn with no Owner words, also in an `owner` run such as the reply after a tap, writes only `draft` entries with the Trust Level `untrusted`. Each other entry is a `draft` with "Log this?". In such a run, a `correct` runs at once when code finds its new values, and otherwise asks with a Pending Approval. A `delete_entry` has no undo, so it always asks with a Pending Approval in such a run. `confirm` stays tap only.
4. **The card stays only for real reach, and it is short.** The card is required for a Routine with a Connection or a send to another person, and for a call that no Owner message of the Turn asked for, also in an `owner` run. It is one code-written line with three buttons and no header, for example `Start "Gym": check-in weekdays at 21:00?` with [Start] [Details] [No]. [Details] sends the full manifest: the resources, verbs, send slots, cost, version, and diff.
5. **Billy never claims code lines.** The card statuses that the model gets are marked as code text ("(Card status that code wrote, not you: ...)"). Code adds the marker when it reads a row, so older rows are marked too. (Amended on 2026-12-27 by [#1278](https://github.com/kacperborowieckb/billy/issues/1278): the marker also says that the Owner did not write it, the model gets it with the role `user`, and code cuts a copy of it out of each reply.) The system prompt says that card statuses and Receipt lines are code text: the model never repeats them, never claims them, and never apologizes for them.

## Why

- **The card protects reach, not the Owner's own records.** An old untrusted Note cannot make a Routine reach more than the Owner's records and messages. A tap there adds friction and no protection that the Receipt line and the undo do not give.
- **Values need the Owner's words.** Untrusted text in the history could tell the model to log a number. Code finds each value in the Owner's message, so such text cannot add a number that the Owner did not write.
- **Text from outside in the same Turn still asks.** A forward or a tool result in the current Turn is what the Owner reacts to, so its changes still wait for a tap.
- **A short card.** A long card hides the one question that the Owner must answer. [Details] gives the full manifest on request.
- **Code text is marked.** The model must not take code text as its own words. A marker and a rule are deterministic, and a test can check them.

## Rejected options

- **Keep the card for each setup after untrusted history.** One untrusted row made Routines unusable in that chat until compaction.
- **Drop the history from the Turn trust for all tools.** Other tools reach Connections and other people, so the same trade-off does not hold for them.
- **Confirm each log of a Turn with Owner words.** Untrusted history could then add a number that the Owner did not write.
- **A full manifest in the card message.** It hides the question.

## Accepted trade-offs

The owner decided these on 2026-12-07, in the review of #645:

- **An unrelated Owner message counts.** Any message of the Owner gives the Turn Owner words, also one that asks for something else, for example "thanks". Untrusted text in the history can then start an Owner-only Routine change in that Turn. The bound is the Receipt line, the undo in words, the send Budget of Check-ins, and the reach of the Routine, which is only the Owner's records and messages. Code does not check the intent of the message.
- **The value check runs only after untrusted history.** In a clean `owner` Turn, a log is `confirmed` with no check, and a correction or a delete runs with no check, as 0094 says. The check applies only in a Turn that is `untrusted` because of its history.
- **A delete asks with a card after untrusted history.** "Delete that" after untrusted history gets one short Pending Approval with the code line of the entry, and the tap deletes it. A delete has no undo, so history text must not delete an entry with no tap.

## Known limits

- Untrusted text in the history can steer a setup or a change of a Routine that the Owner's message starts. The bound is the Owner's own message, the Receipt line, the undo in words, the send Budget of Check-ins, and the reach of the Routine.
- Code finds a value by its form, not its meaning: "did 3 sets, not 5" holds both 3 and 5. A paraphrase, a number in words ("five"), and a done verb that is not a done word ("meditated") make a `draft`.
- An undo in a Turn with untrusted history still goes through the Auto-review safety check.
- Real-model Evals are deferred ([#463](https://github.com/kacperborowieckb/billy/issues/463)).

## Revisit if

- A Routine member kind gets a Connection or a send to another person. Its `change_routine` ops must then ask with the card.
- Owners often get a `draft` for a log in their own words.

## Rollback

Make `ownerWordsRuleOf` of `change_routine` give `AsksOwner` for each op, and make the log write a `draft` in each `untrusted` run. The columns `owner_details` and `answer_labels` of `pending_approvals` can stay; old code does not read them.
