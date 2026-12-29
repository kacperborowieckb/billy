# 0171: The live view of a Browser Task

Status: accepted

Date: 2026-12-29

Issues [#1299](https://github.com/kacperborowieckb/billy/issues/1299) (Telegram) and [#1300](https://github.com/kacperborowieckb/billy/issues/1300) (the app), of spec [#1088](https://github.com/kacperborowieckb/billy/issues/1088). The repository owner agreed on the product rules of the spec. The mark **(chosen in this record)** shows a rule that the spec does not say. Terms follow [CONTEXT.md](../../CONTEXT.md). The current rules are in [Background Jobs](../areas/background-jobs.md#the-live-view) and [Browser](../areas/browser.md#the-pictures-of-the-live-view).

It changes these records:

- [0139](0139-billy-picks-the-form-of-a-job-result.md), rule 7: the button Show me opens the live view in place of one picture. "Show me" in words still gives one picture.
- [0146](0146-messages-show-no-receipt-lines-and-no-control-buttons.md), rule 6: Show me now opens a view that has a Stop button. No message has a Stop button because of it.

The rules of [0143](0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md) stay and hold here: one page that opens from the chat, an address with no secret, and an Owner that comes from the proof.

## Decision

1. **Show me opens the live view of its job.** It is a page inside Telegram and a screen of the iPhone app, with the whole page of the browser, one line about the step, and a Stop button. The Owner zooms with two fingers, in Telegram also with two taps. A new picture keeps the zoom and the place.
2. **The line is the line of the current screen**: the host and the step, from code. No model writes it.
3. **The view lives as long as the browser of the job is open.** That includes the page that waits for a tap or for a code, and the send. Watching starts no machine and does not make the hold longer. With no open browser, the view says what the job does and becomes live by itself.
4. **Stop does the same as a stop in words.** When the send of a form already started, the view says before and after the tap that Stop cannot take it back.
5. **The phone asks, and the server waits** (chosen in this record). One request names the picture that the phone has. The answer comes when there is a newer one, or after 2 seconds with the word that the page did not change. There is no open channel to the phone, so there is nothing that can stay open and look live. A view that got no answer for 5 seconds is gray and says that the connection is lost.
6. **Only two requests exist: watch and stop.** Watch takes the job and the id of the last picture. Nothing else from a phone reaches the server.
7. **The proof of an open view is a watch pass** (chosen in this record). The login of Telegram is good for 10 minutes, and a job can be longer. So each answer gives a new pass for this Telegram account and this job, signed with a key of the bot token, that is good for 10 minutes. The Directory is read on each request, before and after the wait for a picture, so a suspended Owner gets nothing at the next picture. A view that was hidden for more than 10 minutes needs a new tap on Show me.
8. **A picture does not touch the task.** The browser takes it in a DevTools session of its own on the same page, over the connection of the task (`BrowserSession.nextPicture`). It takes no look, so the element numbers stay. All viewers share one picture, and the next one starts at least 250 ms after the last one. A picture that hangs for 3 seconds is given up, and the next one uses a new session.
9. **A picture lives only in the answer.** Code writes it in no model request, File, Trace, Journal Entry, or log. The app keeps it only in memory.
10. **The app has its own screen on the same contract** (chosen in this record). The proof is the device secret on each request, so the app gets no watch pass. The Directory is read before and after the wait, so a revoked Device gets nothing at the next picture. The rules of what the view shows, and when a picture is old, are one module for both places (`live-watch.ts` in `packages/billy-page`). Only the drawing differs: the app uses the text, the button, and the zoom of iOS.
11. **The button in the app names its job** (chosen in this record). The shown button has `watchedJobId`, and the app then opens the view. A stored button of an earlier message has no such field, so it still asks for one picture. An older app does not know the field and also asks for a picture.

## The engines

The issue asked for a trial of both engines before the view was built. A temporary Worker ran one task with seven fixed steps on public pages and on a page that moves all the time, with no model. The runs with a view and with no view took turns (2026-12-28).

|  | `computer` | `browser-run` |
| --- | --- | --- |
| First picture after the view opened, with the start of the browser | 3.5 to 4.5 s | 1.5 to 2.9 s |
| Pictures in a second while the page moves | 3.5 to 4 | 3.5 to 4 |
| Time from the picture to the phone, middle of each run | 35 to 82 ms | 44 to 171 ms |
| The longest time in each run | 247 to 744 ms | 172 to 1145 ms |
| Data in a minute while the page moves | 6.3 to 7.3 MB | 6.4 to 7.7 MB |
| All steps with a view | 9.8 to 10.2 s (10 runs) | 10.3 to 11.7 s (6 runs, one before the series) |
| All steps with no view | 9.8 to 10.3 s (10 runs) | 10.3 to 12.5 s (5 runs) |

- **Both engines give the moving picture.** No engine needs the mode "a new picture after each step", so the code has none.
- The steps gave the same pages, the same number of elements, and the same text with a view and with none.
- Two viewers at the same time on `browser-run` got the same pictures, and the steps took 10.3 s.
- In 2 of the first 4 runs on `computer`, no picture came at all: Chrome never answered the first request for a picture while the page started. The 3 second limit of rule 8 comes from this. After it, each run got its pictures.
- A look-up on a real shop has much less motion: about 2.2 MB in a minute.

## Reasons

- An Owner who waits wants to know if the work goes well. One picture answers this for one moment.
- A picture for each request needs no second service, no video code, and no open socket. A lost connection is only an answer that does not come.
- A still page costs almost nothing, because an answer with no change has no picture.

## Rejected options

- **Two buttons**, one for a picture and one for the view. The view shows more, and a picture still comes in words.
- **A view that follows Billy's place on the page.** The Owner loses the page that they read.
- **A view with no Stop.** The Owner sees something wrong and has to go back to the chat and type.
- **A link that works for everyone.** Whoever gets the link sees the page.
- **Hiding the page while code types details.** The Owner sees their own details, and this is the moment that they want to check.
- **The screencast of Chrome.** It sends each frame of a moving page and costs much more of the processor. The view needs only the newest picture.
- **A WebSocket.** It needs its own check of the Owner while it is open, and its own sign that it is still alive.
- **The Telegram page in a web view of the app.** It needs a bridge for each request and each picture, and it draws the button and the text again that iOS already has. The part that must be the same is the rule when a picture is old, and that is shared code.
- **A watch pass for the app too.** The app has a secret that is good until a revoke, so a second proof adds only a second way to be wrong.
- **A longer limit for the login of Telegram.** It would hold for each page and for each connect link.

## Known limits

- In Telegram, `Show me` of an Instance with no `EDGE_PUBLIC_URL` gives one picture. The app does not need this address.
- A step that ends in less than 250 ms can have no picture of its own.
- The pictures are JPEG files with a quality of 60, one for each pixel of the page. Small gray text can look rough at a large zoom.

## Review when

- Owners complain about the data on a mobile connection.
- An Owner wants to touch or type in the page.

## Rollback

Make `undoButtonsOf` give no `watchedJobId`. The button then gives one picture again in both places, and the routes and the page can go in a later change.
