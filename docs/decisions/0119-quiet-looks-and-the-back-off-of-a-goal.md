# 0119: Billy looks at the goals three times a day in silence, brings finished help, and backs off when the Owner ignores it

Status: accepted

Date: 2026-12-16

Partly superseded: [0152](0152-the-brief-is-permanent.md): Goal Help that is not urgent waits for the Brief only while a daily Brief is active. Else a Quiet Look sends it.

[0121](0121-goal-job.md) lets a look start one small research job a day in place of its own work. The question of section 5 holds for that job too. [0122](0122-suggested-watch.md) adds the suggested watch as a kind of Goal Help, and the back-off of section 4 counts messages: help that came in one message counts once. [0123](0123-lessons-from-self-started-help.md) lets the help of a job be a message of its own after one useful result, and stops a kind of job for a goal after three results that did not help.

[0136](0136-a-goal-uses-the-normal-job.md): a look starts a job of the normal engine for the goal whose last job is the oldest, not only one a day. [0137](0137-planned-jobs.md): a look that started no job can plan one for later.

Issue [#1006](https://github.com/kacperborowieckb/billy/issues/1006), spec [#1003](https://github.com/kacperborowieckb/billy/issues/1003). The repository owner approved the spec, the cap of $0.50 a day, and the one question before a Web Search about a health, money, or relationship goal on 2026-12-16. Terms follow [CONTEXT.md](../../CONTEXT.md).

The mark **(chosen in this record)** shows a rule that the spec does not say.

The current rules are in [Goals](../areas/goals.md#the-quiet-looks).

## Decision

### 1. The Quiet Look

- **Three looks in each local day.** Each one is a Daily Schedule with the Action `QuietLook`, at 1/6, 3/6, and 5/6 of the time between two Quiet Hours (chosen in this record). With the default Quiet Hours these are 10:20, 15:00, and 19:40.
- **No look is made up for.** A look that is late to another local day, a fourth look of a day, and a look that came into Quiet Hours do nothing. When several looks are late together, only the last one runs. A look that a restart cut makes no second model call.
- **Code decides if there is something new.** It compares the active plans, the events of the next 7 days in Google Calendar, and the Open Loops with what an earlier look saw. With nothing new, the look ends with no model call. An unchanged goal is new again after 7 days, and a repeating event after 30 days (chosen in this record).
- **Small calls, not one large one.** The first picks at most one goal. The second sees only the words of the goal and names its topic, one time for each goal. The third does the work, with tools that only read.
- **A look helps with a Goal Plan.** The calendar and the tasks count only as news for an active plan. An Owner with no active plan gets no look (chosen in this record).

### 2. Help, not reminders

- The result of a look is finished help, one question, or nothing. The finished thing is stored. The message has one short sentence, and the button Show me sends the stored text with no model call. So one tap is enough, also when the model is not available.
- Help goes out at once only when the model says that it loses its use before the next Brief, it is not in Quiet Hours, the send Budget has room, and the goal is not muted. All other help is in the next Brief with its button.
- Code keeps all help of a goal. Help with the same text or the same result as earlier help is dropped. The work call does not see the text of earlier help that used outside text, except the question that the Owner answered with Yes. That text would take the Web Search and the plan updates from each later look of the goal. So a small call with no tools compares the new help with it (chosen in this record).
- Help that no Brief told after 7 days is dropped (chosen in this record).

### 3. Without a tap, a look only reads

- A look has a fixed set of tools: the Notes, the Open Loops, the read tools of the Connections, and the web when the goal permits it. Code refuses each other call, also one that the gate would let run in a chat, such as an undoable change.
- A refused call makes no Approval card. A draft is in the help, as text.
- A look that read outside text changes no plan. Calendar text is outside text. The same look also gets no free Web Search, as each other run after outside text.
- A tap on Yes answers the question and is news for the next look. It is no permission to send, book, or pay. The Owner asks for that in the chat, and the gate of the chat decides.

### 4. The back-off

[0019](archive/0019-proactivity.md) says that an Outcome is evidence for the agent and not a stop rule. For goal messages this record changes that. Code now stops by itself:

1. After two ignored messages about one goal in a row, that goal gets no look for 7 days from the end of the second response window.
2. Then it gets one smaller try.
3. When the Owner ignores that one too, code pauses the plan, and the next Brief says so.

Each answer ends the back-off: a tap on any button, a reply, "less of this", and a change of the plan in words. Help inside a Brief counts in the same way, with the Outcome of that Brief (chosen in this record). The rule holds only for goals. A follow-up of an Open Loop has no such stop.

"Less of this" after a goal message mutes the goal: its help comes only in the Brief, until the Owner takes the Mute back.

### 5. One question before the first Web Search

- The topic call says `health`, `money`, `relationship`, or `other`. When a goal fits two topics or the model is not sure, the instruction says not to answer `other`. An answer that code cannot read leaves the goal with no rule and no search, and the next look asks the model again.
- For the first three topics, the look has no web tools. When the model cannot help without them, the next Brief asks one time, with Yes and No.
- The answer is a field of the Goal Plan. It counts for that goal only. No answer is a no. A change of the goal itself clears it.

### 6. The cost

A look is work that Billy starts. Its Model Task `quiet_look` (on the `secondary` route) counts toward the Self-started Budget of [0118](0118-goal-plans-and-one-self-started-budget.md), and so does each Web Search of the look. Code checks the Budget and the Owner Cost Limit before each model run of the look. It does not check between the steps inside the work run, as for each other run.

## What this changes in earlier records

- [0118](0118-goal-plans-and-one-self-started-budget.md), section 3: the Budget counts a sixth Model Task, `quiet_look`. Section 4: the question that it left open is built.
- [0114](0114-night-review.md): nothing in the night changes. `selfStartedReplyOf` is now the one call path for the Night Review and the looks.
- [0082](0082-model-route-format.md): the `secondary` route of the repository value has the Model Task `quiet_look`.

## Why

- **Code before the model.** Most looks find nothing. The comparison costs nothing, so three looks a day cost almost nothing on a quiet day.
- **A goal and not an Open Loop.** A goal has no due time, so a person who does not answer cannot end the messages with "done". Without a stop in code, Billy would write about it for ever. An Open Loop ends when it is closed or its due time passes.
- **The topic call sees only the goal.** The rule that protects the Owner must not depend on outside text. A calendar event cannot tell this call that a goal about an illness is "other".
- **No Trace.** A look writes its result, its Usage, and its help. A Turn Trace would hold the same text a second time. So `pnpm control trace` does not show a look (chosen in this record).

## Rejected options

- **One call with all sources and all tools.** It would cost the most on each look, and calendar text could change the topic of a goal.
- **A tool set with the gate of a chat.** The gate lets undoable changes run with no card after owner text only. A fixed set that only reads is simpler to prove.
- **A back-off for follow-ups of Open Loops too.** An Open Loop has an end, and the Follow-up Habits already learn from the Outcomes.
- **The answer about Web Search as one setting for all goals.** The owner of the repository asked for one answer for each goal.
- **The text of all earlier help in the work call.** One web page would then stop the Web Search of the goal for good.

## When to look at this again

- A Web Search is refused in most looks that found something in the calendar.
- Owners ignore more than half of the goal messages, or most plans end paused by the back-off.
- The looks use so much of the Self-started Budget that the Night Review often ends with `cost_budget`.

## Known limits

- After the deploy of this record, an older version cannot read the new Schedule Action, the new kind of Proactive Message, and the new plan change `noted`. A rollback needs a fix of these records first.
- Two looks can find the same help in other words. A model compares them, and it can be wrong.
- A look that starts with outside text, such as a calendar event, cannot search the web. So "i picked 3 gifts" comes from what the model and the Notes know.
- A reply in words after the 24 hours of the response window does not end the back-off. A late tap does.
- Only Google Calendar is read before the model. Other Connections are tools of the work run.
- The Web Searches of the Brief itself do not ask this question. The Brief follows its own rules.
- The plan updates of a look have no Receipt line. `goal_plan` with op `list` shows the plan.
- No real model has run a look. Only the scripted model proves the rules.
