# 0139: Billy picks the form of a job result, and the Owner can see the current screen

Status: accepted

Date: 2026-12-24

Partly superseded: [0171](0171-the-live-view-of-a-browser-task.md): in Telegram, the button Show me opens the live view (rule 7).

Issue [#1087](https://github.com/kacperborowieckb/billy/issues/1087), of spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Browser](../areas/browser.md#pictures) and [Background Jobs](../areas/background-jobs.md#pictures-and-the-form-of-the-result).

It changes these records:

- [0129](0129-the-browser-task-and-its-step-classes.md), section 8, "The result": a result can have more than one picture, and `found` with a picture that is the whole answer needs no quote. The rules for `look` and `commit`, the closed input, and the excluded sites stay.
- [0108](0108-background-job.md), "no progress messages": Billy can send pictures during a job.

## Decision

**Billy picks the form that gives the Owner the most value.** The prompts give the model this goal and the reasons, and no list of cases. Code holds the safety rules and the limits of the Channels.

1. **The browser model marks a page to show.** Each move can have `show`, a short comment. Code takes the picture before the step runs, with no extra model call.
2. **Pictures can be the whole answer**, also pictures of more than one page. Then `found` needs no quote, and code drops an answer in words. An answer in words still needs quotes from the last look.
3. **The end page is the fallback.** When the task marked no page, code keeps a picture of the last look, as before. It also keeps one when the site stops the task, so that the Owner can go on from there.
4. **Billy places the pictures.** Each picture of a job has a number, also a picture of a Part. The result is one text, or a list of texts, pictures with a comment, and albums, in the order of the model. Code checks each number and writes each link.
5. **Two defaults.** When Billy places no picture, code sends the pictures after the text. When Billy places one, the others stay out. Billy can also leave out all of them.
6. **Pictures during the job.** The tool `send_pictures` sends them at once. For an Owner who wants to follow, the closed choice `pictures: follow` of `run_browser_task` makes code send each picture when it is taken.
7. **The current screen** is a new picture of the open browser, with one line that code writes from the step that runs. The Owner gets it with the button **Show me** or the chat tool `show_current_screen`. With no open browser, Billy says what the job does and sends no earlier picture.
8. **A picture does not touch the task.** The Browser Engine has a separate `picture`. It takes no look, so the element numbers of the next step stay the same.

The job gives the browser no new free text. `pictures` has three values: `when_useful`, `asked`, and `follow`. The text of a picture and its comment are Untrusted Content.

## Reasons

- A fixed rule, such as the newest picture of each site, dropped pictures that the Owner asked for, and sent pictures that said nothing.
- The model that sees the page knows best when a picture helps. The model that writes the result knows best where it belongs. So each one decides its own part.
- An Owner who waits for a job has one question: what does it do now? A new picture answers it. An old picture as the current screen is a false answer.

- With the real model, a comparison of two pages first went back and forth up to 18 times, because an answer in words can come only from the last page. Three changes brought it to 2 steps: the list of the shown pages, the refusal that names the way out, and the rule that no view is kept twice.

## Rejected options

- **A list of cases in the prompt**, such as "send a picture for flats". Each new kind of request needs a new line, and the model stops to think about the Owner.
- **A second model call that picks the pictures.** It costs money and time, and the call that writes the result already has the list.
- **The current screen from the last look.** It can be some steps old.
- **Pictures in the messages of Goal Jobs** ([0136](0136-a-goal-uses-the-normal-job.md)). Not in this decision.

## Known limits

- Telegram shows the comment of a picture in an album only when the Owner opens the picture. So the tool text tells the model to put what matters in a text, and the default sends the pictures one by one.
- An album holds 10 pictures. Code splits a larger one, and no picture stays alone.
- The app shows an album as pictures one after the other, with no group.
- Billy sees the comments of the pictures and not the pictures.

## Revisit if

- Owners often ask for a picture that a job took and left out.
- A live view ([#1088](https://github.com/kacperborowieckb/billy/issues/1088)) makes the current screen unnecessary.

## Rollback

Remove `show`, `pictures`, `send_pictures`, and `show_current_screen` from the tools, and make `result` a text. The code default then sends the picture of the end page after the text. The new columns and the table can stay.
