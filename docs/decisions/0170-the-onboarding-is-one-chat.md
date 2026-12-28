# 0170: The onboarding is one chat

Status: accepted

Date: 2026-12-28

Issue [#1291](https://github.com/kacperborowieckb/billy/issues/1291), part of the spec [#1286](https://github.com/kacperborowieckb/billy/issues/1286). It replaces the onboarding topics of [#566](https://github.com/kacperborowieckb/billy/issues/566) and the onboarding question of the Brief in [0114](0114-night-review.md) and [0118](0118-goal-plans-and-one-self-started-budget.md). The current rules are in [Schedules and proactivity](../areas/schedules-and-proactivity.md#onboarding).

## Decision

1. **One open question starts the setup.** The tap on `Let's go` gets a fixed text of code, with no model call. It asks for goals, habits, and things that the Owner forgets, all at once.
2. **One Turn sets up all that the answer names**: a Goal Plan for each goal, a Routine for each habit, and a Reminder for each thing to remember. Billy picks a day and a time when the Owner gave none. One reply names each thing with its time, and also the local time, the Quiet Hours, and the time of the Brief that Billy assumes. The Owner corrects them in words.
3. **Code sends the rest in a fixed order.** The Connect buttons for Google Calendar, Gmail, and Notion follow the reply that ends the setup. Then comes the [first look](0169-the-first-look-is-a-read-only-run-that-answers-the-connect-tap.md). The voice card is last: after the first look, or with the reply to the next message when nothing is connected.
4. **Billy asks at most two times.** A first message with a task gets its result first, and the question one more time in the same reply. The model says with the tool `end_onboarding` that the Owner answered or skipped. After the second reply code ends the onboarding also without that call.
5. **The Journal holds the state.** `OnboardingQuestionAsked` and `OnboardingEnded` are the only records. An Owner from before this change has neither, so they get no question, no buttons, and no voice card.
6. **The Brief asks no setup question.** Its other questions stay.
7. **A one-time Reminder keeps its local time when the zone was only a guess.** The Schedule stores the zone in which its local due time was read. When a zone of the source `guess` is replaced, code moves each such Schedule to the same local time in the new zone. The model marks a span from now ("in 20 minutes") with `fromNow`, and that Schedule keeps its instant. A change of a zone that is not a guess moves no one-time Schedule, as before.
8. **The model never sees the sample of a voice in a stored change.** The line of a changed voice is only "Sound <Title> from now on".

## Reasons

- An Owner sees the first result after one message. Each more question before that is a reason to leave.
- The setup is saved before Billy reads a mail or an event, so text from outside cannot change it, and the Turn needs no tap.
- A guess that Billy shows can be corrected in one message. A guess that Billy hides sends a message at night.
- The Reminders of the setup come before the Connect tap that corrects the guess. With the old rule, each of them would then come at the wrong hour.

## Rejected options

- **Follow-up questions in the Brief.** The setup then lasts for days, and each morning message ends with a question that does not help the Owner.
- **A setup page.** The Owner is in a chat, and a page is a form before the first result.
- **One short question after the other.** It delays the first result, and an Owner who stops in the middle has nothing.
- **A model call for the first question.** The text is always the same, so a call only adds time and cost.
- **A table or a preference for the state.** The Journal already records both events in order.
- **A rule in code that finds "in 20 minutes" from the due time.** It cannot know what the Owner meant for "at 18:00" said at 17:40.

## Known limits

- With no known zone, Billy asks for the city in the first reply. It is the only question of that reply. The next reply ends the onboarding.
- A goal of the first message that the model sets up only in a later Turn needs a tap, because the words of the Owner are not in that Turn. So the instructions tell the model to set up goals at once, also with no zone.
- A reaction with no text to the first message counts as the reply with the second question.
- After a stop of the Agent between the reply and the messages after it, the Connect buttons are not sent, or they come after the next reply. The Owner can ask to connect a service.
- Only a guess moves one-time Reminders. When the zone of a Connect tap is wrong too, for example through a VPN, they stay at their instant when the Owner corrects the city.
- A Reminder whose local time already passed in the new zone comes at once.
- After an uncertain send, or a stop between the send and its record, the voice card is not sent again. The Owner can ask which voices Billy has.
- A Reminder from before this change, a Planned Job, and an extra Brief keep their instant when a guess is replaced.
- Only runs with the real model show that one Turn sets up each thing and that the reply is short.

## Review

Look at this again when new Owners often answer with only one thing, or when they often correct the times that Billy picks.

## Rollback

The migration adds one column that can be null, so it can stay. Earlier code refuses the two new Journal Entries, so fix forward.
