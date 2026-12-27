# 0162: Words of the Owner withdraw a Form Card before the job looks again

Status: accepted

Date: 2026-12-27

Issue [#1260](https://github.com/kacperborowieckb/billy/issues/1260), part of the spec [#1253](https://github.com/kacperborowieckb/billy/issues/1253). It extends [0161](0161-the-one-send-of-a-form.md) and section 5 of [0108](0108-background-job.md). The current rules are in [Browser](../areas/browser.md#a-change-in-words-before-the-tap) and [Background Jobs](../areas/background-jobs.md#steering).

## Decision

1. **The words and the tap use the same row.** A tap changes the state of the Pending Approval from `pending` to `approved`. New words of the Owner change it from `pending` to `withdrawn`. The store of the Personal Agent has one writer, so only one of the two happens. The claim of [0161](0161-the-one-send-of-a-form.md) comes only after `approved`.
2. **Code withdraws first.** One transaction keeps the words and withdraws each open Form Card of the job. Only then the job wakes. No model decides about the withdrawal, and it comes also for words that change nothing: the job then offers the same form again.
3. **Only a job with a form wakes.** A job that waits for a tap on another kind of card reads the words after the tap, as before.
4. **Words that come during a step win over that step.** When the step ends, code withdraws the Form Cards that it made. A step that wanted to end the job goes on instead, and its result goes in the notepad.
5. **A reply to a card is bound to its job by code.** Code finds the job from the id of the message. The words of that reply never go to another job, and a stop in that reply stops no other job, also when the model names one.
6. **Each message of the Owner is one row.** The key was the Turn. A Turn that starts again with one more message then lost that message.
7. **A changed form starts from the last one.** The input `form.changes` has the number of a form. Code gives the browser the page where that form started and what it holds. The goal is the new words of the Owner, and code sets it. The model needs to write no URL and no goal. Words that hold a contact value or are too long are not used as the goal, and the gate then checks the goal of the model as before. When the model leaves the number out and its goal is not in the words of the Owner, code takes the last ready form that does not hold the new words. In a real run the first look failed, and the model then tried again with its own goal and no number, so the gate refused it and the errand ended.
8. **Words during a tapped send wait for its end.** The inbox handles one Event at a time, so code reads the words after the send. When the send made a new card for the same plan, the words withdraw that card.
9. **New words are those that no ready form holds yet.** A step can read words and make no form. The next step gets them again together with later words.
10. **A job does not end with a text while no form holds the new words.** Code refuses the first such `finish_job`. In a real run the job read "three people", made no new look, and told the Owner to tap the card that the words had withdrawn. (Added on 2026-12-27 by [#1278](https://github.com/kacperborowieckb/billy/issues/1278). [0165](0165-a-form-of-own-work-becomes-an-errand-of-the-owner.md) extends it to an end with no text.)

## Reasons

- An open card for an old plan is a send that the Owner does not want any more. So the card closes before any slow work starts, and a tap during the look sends nothing.
- A second lock beside the state of the Approval would need its own order with the tap. The state already has one.
- After a job read a web page, the browser takes only a goal in the words of the Owner and a URL that the step found ([0111](0111-page-read-and-found-url.md), [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md)). "one hour later" is such a goal, but alone it says nothing. The number of the form gives the rest, and no safety rule changes. When the model copied the words itself, one of two real runs wrote them in a different way, the gate refused the goal, and the errand ended.

## Rejected options

- **Change the open card in place.** A tap can arrive while the text changes, and then it is not clear what the Owner agreed to.
- **Let the chat model withdraw the card with `withdraw_proposal`.** A forgotten call leaves an old card open.
- **Let the model write what the last form holds into the goal.** That is text from a page in the words of the model, so the gate refuses it.

## Known limits

- When the words and the last part of the sending of a card come at the same moment, the card can stay in the chat with its button. A tap on it sends nothing and shows that it is withdrawn.
- The model decides if words with no reply fit one errand or more than one. When it is not sure, it asks.

## Revisit if

- The Owner often has two errands open and answers with no reply.

## Rollback

Go back to the earlier version. The migration only adds the column `read_in_step`, which the earlier version does not read.
