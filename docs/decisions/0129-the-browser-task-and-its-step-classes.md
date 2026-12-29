# 0129: A Browser Task runs apart from private data, and code gives each step a class

Status: accepted

Date: 2026-12-22

Issue [#1081](https://github.com/kacperborowieckb/billy/issues/1081), part 1 of spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). Terms follow [CONTEXT.md](../../CONTEXT.md). [#1083](https://github.com/kacperborowieckb/billy/issues/1083) built the first part. The current rules are in [Browser](../areas/browser.md#the-browser-task). The machine and the engine are in [0128](0128-the-owner-computer-and-the-browser-engine.md).

[0111](0111-page-read-and-found-url.md) and [0113](0113-standing-permission-over-typed-effects.md) ask for a record before Billy clicks on a page. This is that record.

## Decision

1. **A Browser Task is one goal on public sites**, run as a loop: look, choose one step, look again. It is a tool of the Job Turn, so it always runs outside the chat ([0108](0108-background-job.md)).
2. **Closed input.** The task gets its goal text, an optional start URL, the locale, and the time zone. It cannot read Notes, the Profile, Files, or a Connection. A page can ask for private data, and the task has none to give.
3. **The goal text leaves Billy.** It follows the source rule of a Web Search query ([0102](0102-gate-decides-by-value-source.md), [0125](0125-own-accounts-together-and-the-web-after-private-text.md)): after private text in the run, it asks the Owner or is denied. [0131](0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md) supersedes this source rule: only text that can be private closes the browser.
4. **Closed steps:** open, click, type, choose, scroll, back, and finish. A step names an element of the last look. The model writes no code for the page.
5. **A look gives text and state.** It has the visible text and a numbered list of elements, each with its state: enabled, disabled, crossed out, or selected. In an early test, plain text alone read crossed-out times as free.
6. **Code gives each step an effect class: `look` or `commit`.** The first version runs only `look`. A `commit` step ends the task as `needs_owner`, with the link to the page. [0158](0158-form-actions-of-the-browser.md) changes items 6 and 7: a step is a `look` only when code knows that it has no lasting effect.
7. **`commit` is at least:** a field for a password, payment, name, email, phone, or address; a value that is an email address or a phone number; a button of a form with such a field; a file upload; and a permission question of the browser. Downloads are off.
8. **The result** is `found`, `not_found`, `blocked`, `needs_owner`, or `failed`, with the final URL and a screenshot. `found` must come from the last look. Each string of a result is Untrusted Content, except after [a block with no text of a site](../areas/browser.md#a-block-with-no-text-of-a-site), where the result has the address that the task was sent to. [0139](0139-billy-picks-the-form-of-a-job-result.md) changes this: a result can have more than one picture, and a picture can be the whole answer with no quote.
9. **After a dropped connection**, the task connects again and takes a new look, or ends as `failed`. A look from before the drop is never the current state.
10. **Records** keep the host, the step kinds, and the outcome. They keep no typed value, no full URL, and no page text, as for a Page read.

## Reasons

- A page can tell the model anything. So the border is the closed input and the class that code gives, not an instruction to the model.
- A `commit` class now, with no caller that can go around it, gives actions with Approval a place later. The gate then shows a card with the exact values.
- A false "this time is free" costs more trust than "I could not check".

## Rejected options

- **Browser steps as tools of each Turn.** Private text and page text then meet in one run, and a page can ask for the private text.
- **Page scripts that the model writes.** Code cannot give a class to the effect of free code.
- **An instruction that tells the model not to submit.** A page can write a stronger instruction.
- **No `commit` class until the first action.** The first version then needs a different way to refuse a form, and callers change later.

## Known limits

- Code decides the class from the page, and a page can hide what a button does. A `look` click can still have an effect on the site, for example a count of visits. The task holds no login and no private data, so the effect is small.
- The goal text can hold a fact about the Owner, because the Owner wrote it.

## Revisit if

- Billy gets logins or actions. Both need a rule for the `commit` card and for private data on the machine.
- A test page causes a `commit` effect through a step with the class `look`.
- Real look-ups often end as `needs_owner` for a step that has no effect.

## Rollback

Remove the tool from the Job Turn tool set.
