# Browser

The accepted design is [decision 0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md), [0129](../decisions/0129-the-browser-task-and-its-step-classes.md), [0130](../decisions/0130-site-identity.md), [0158](../decisions/0158-form-actions-of-the-browser.md), [0161](../decisions/0161-the-one-send-of-a-form.md), [0163](../decisions/0163-one-errand-keeps-its-page-and-its-path.md), [0171](../decisions/0171-the-live-view-of-a-browser-task.md), and [0160](../decisions/0160-chrome-starts-from-a-machine-snapshot.md), spec [#1080](https://github.com/kacperborowieckb/billy/issues/1080). Terms follow [CONTEXT.md](../../CONTEXT.md): Owner Computer, Browser Engine, and Browser Task.

This doc holds only the rules that are true in code. They come from the Browser Engine and the Owner Computer ([#1082](https://github.com/kacperborowieckb/billy/issues/1082)), from the Browser Task ([#1083](https://github.com/kacperborowieckb/billy/issues/1083)), from its honest endings ([#1084](https://github.com/kacperborowieckb/billy/issues/1084)), from its control points ([#1085](https://github.com/kacperborowieckb/billy/issues/1085)), and from the look-ups with the real model ([#1086](https://github.com/kacperborowieckb/billy/issues/1086)). `read_page` does not use it and stays on the quick action of Browser Run ([Page read](mcp-connections.md#page-read)).

## The Browser Task

- **One tool of a Job Turn.** `run_browser_task` is in the tool set of a Background Job ([Background Jobs](background-jobs.md#job-turn)). A [Part](background-jobs.md#parts) of a job has it too, with its Part Brief as the words of the Owner. A Goal Job of the kind `research` has it as each other job, and the chat does not. So the Owner can write other messages while the task runs.
- **Closed input.** The model gives the goal (at most 1,024 characters, and only things that one page of a site can show), an optional start URL, and a locale such as `pl-PL`. Code adds the time zone of the Owner and the current time. The model calls of the task get only this, the steps so far, and the last look. They get no Note, Profile, File, Connection text, or notepad. Code refuses a goal that holds an email address or a phone number.
- **The loop.** Look, one move, look again. Each move is one model call of the Model Task `background_job` and writes its Usage row. The input of a move is written once and is in no prompt cache.
- **What the model sees of a page.** One text in reading order, in which each element has its number at its place: `[12] text` for a link or a button, and `[19 field "Price"; value "x"]` for the others. So the model sees which price belongs to which button. A crossed-out or disabled link or button whose name is in the text has no number. At most `pageReadMaxCharacters` characters go to the model: of a longer page, the first 75% and the last 25%, because a cookie dialog often stands at the end. After a step on the same page, a line names the elements that are new, such as the suggestions under a search field. When more than 10 are new, there is no such line.
- **What the model sees of its steps.** Each step with its result. A failed step has the reason. When a different part of the page covers the element, the reason names the elements of that part, at most 6, so the model knows which one closes it. After a step that changed nothing in the text and the elements, a line says so. The model can add a short note to a step (at most 300 characters), and it reads the note at the next moves.
- **What ends a task that has no answer.** No count of moves does it ([#1105](https://github.com/kacperborowieckb/billy/issues/1105)). Before each move, code checks three things, and each ending is `failed` with its reason and the link:
  - the deadline (`time_limit`);
  - the money: the Owner Cost Limit (`cost_limit`), and the money of the job (`job_cost_limit`), which is its cost cap or its daily [Budget](schedules-and-proactivity.md#budgets);
  - the progress (`no_progress`): `browserTaskMaxMovesWithNothingNew` moves in a row brought nothing new. A move brings something new when its step ran and the page then has an address, a text, and elements that the task did not see before, or when it kept a new picture. So a step that fails again and again, a refused move, and a click that goes in a circle count. After half of these moves, a line tells the model to try a different way or to finish. After a dropped connection, the count starts again.
- **Closed moves:** open, click, type, choose, scroll, go back, and finish. A [form errand](#a-form-errand) has two more. The model writes no code for a page.
- **A page cannot choose an address.** After the first page, the task opens only the start URL, a URL in the goal, and a page that it already saw. It reaches each other page through a link of the page.
- **Code gives each step a class:** `look` or `commit`, with the rule of [The class of a step](#the-class-of-a-step). The engine acts only on the same element of the last look. Only a `look` step and a [safe click](#the-safe-click) run.
- **A `commit` step ends the task** as `needs_owner`. The Owner gets the reason, the link, and the screenshot. When the first address is itself the refused step, there is no page and no screenshot, and the Owner gets the reason and the link only in the result of the job.
- **The result** has one outcome: `found`, `not_found`, `blocked`, `needs_owner`, or `failed`, with a fixed reason for the last three, the step kinds, and the final URL. `not_found` can hold quotes and one short answer: why the site does not have it, and what it has that comes closest, such as the free times or the largest group. So the job can tell the Owner what they can choose. Code drops each quote, and an answer with a number, that the page does not show or shows as crossed out or disabled. Each string of a page is Untrusted Content, also the final URL, because a site can choose it. The one exception is [a block with no text of a site](#a-block-with-no-text-of-a-site).
- **`found` needs exact quotes**, except when pictures are the whole answer. Then it has no quote, and code drops an answer in words. Code accepts it only when at least one picture was kept. Before it accepts `found`, code takes a new look and checks that each quote is in it. A quote that is crossed out or disabled in that look is refused, and the task continues. So a time that the page shows only as crossed out is never given as free. The model can add an answer that says which quotes belong together. Code refuses an answer with a number that is not in the usable text of the look, the address, the goal, or the current time.
- **The gate.** The call class is `Read`. In a run that read outside text, the task runs when the run holds no text that can be private and two rules hold ([0131](../decisions/0131-the-browser-closes-for-private-text-not-for-text-with-no-source.md)). The start URL and each URL in the goal is in the words of the Owner or is a [Found URL](mcp-connections.md#page-read). And the goal is an exact part of the words that the Owner gave to the job (the goal, the earlier messages in the start context, and the later messages, no forwards), so a page cannot get a Note or a Profile fact through the goal. Code denies another goal with the code `outside_instruction` and asks for the exact words. Text with no source, such as a forward, a File of the Owner, or an `untrusted` Routine label, does not close the browser. After text that can be private, code denies the call for the rest of the job (`mayHoldPrivateText`, `approval/private-text.ts`): text of a Connection, an `untrusted` Note, a File that a job made (but not the File of an ended job that read outside text only from the web, [0151](../decisions/0151-a-job-gets-the-results-of-earlier-jobs-and-a-web-result-keeps-its-sources.md)), a Script result over stored `untrusted` rows, and each result that no rule names. It does not ask, because a Job Turn also denies a Page read there. After a refusal for the goal or a URL, the reason says how to correct the call, and the job goes on in the same step. The page of the result becomes the source `page:<host>`, except after [a block with no text of a site](#a-block-with-no-text-of-a-site).
- **A refusal is not a block by the site.** Each refusal of the gate has a reason of its own for the browser (`browseRefusals`). It says that Billy did not open the browser because of its own safety rule, and that this call opened no site. The system text of a Job Turn tells the model to say so in the result, and the job list of the chat tells it never to say that the site blocked it. The codes stay `other_connection`, `url_not_found`, and `outside_instruction`.
- **Pictures.** A task can keep pictures of the pages that matter ([Pictures](#pictures)). A failed task and a task that ended at an excluded site have no picture of the end: the Owner gets the reason and the link in the result of the job.
- **One at a time.** One Browser Task runs at a time for each Owner, with each engine. A second task waits in the Personal Agent (`BrowserTaskQueue`), and starts no machine while it waits. The wait and the start of the machine end at the deadline of the task, as `failed` with the reason `time_limit`.
- **Stop.** A Stop of the job ends the task as `failed` with the reason `stopped`: while it waits, while the machine starts, during a step, and before the next step. Code asks each second if the job still runs, and also after each model call. A model call that runs at the Stop ends first, so its Usage row is written, but its move does not run. The same is true for the wait for a late page and for the new browser after a dropped connection. The machine stops, and the Owner gets no result.
- **Cost.** The time of the machine, from its start to its stop, writes one Usage row with the task `browser_task`, the Event id of the Job Turn, and the cost at the hour price of the engine. A failed or stopped task writes it too. After a dropped connection, each of the two sessions writes its own row. A task that only waited has no row. Code reads the [Owner Cost Limit](conversation-and-turns.md#owner-cost-limit) and the money of the job after the wait, before the first machine starts, and before each move. The time of a machine counts only after it stopped.
- **Records.** The Trace and the `BrowserTaskRan` Journal Entry have the host, the step kinds, the outcome, and the reason. After a failure, the host is the host of the last address. It is empty only when the task had no address yet. The Trace of each model call of the task has a mark in place of the goal, the address, the page, and what the model wrote, and the hash of the picture. No record has the goal, a typed value, a full URL, or page text.

## The class of a step

Decided in [decision 0158](../decisions/0158-form-actions-of-the-browser.md). `step-class.ts` gives the class. `tap-reason.ts` gives the reason why an element needs a tap, from facts that `page-controls.ts` reads on the page. `control-words.ts` holds the words in Polish, English, and German.

**Unknown is a `commit`.** A step is a `look` only when one of these rules says so:

| Step | `look` when |
| --- | --- |
| Open an address | the address holds no email address |
| Click on a link with an address | its words name no lasting effect, such as "Cancel my booking". On a page with personal fields, they also do not send or go on, such as "Send" or "Continue" |
| Click on a button | its words close or go back; or they search or show something and no personal field is around it; or it opens a part of the page; or it answers a cookie dialog; or it names a date, a time, or a number, or has the role of an option |
| Click on a button that goes on ("Dalej") | the page asks for nothing personal, and the button posts no form |
| A checkbox, a radio button, a select | always, when it asks for nothing personal |
| Type in a field | the field searches or takes a value such as a date, or it has one line and no personal field near it, or its words name a filter |
| Scroll, go back | always |

- **A word with a lasting effect wins.** The rule reads the name, the visible text, the label, and the title of a button. When one of them sends, pays, orders, saves, signs in, or votes, the click is a `commit`.
- **The submit button of a form with a personal field is always a `commit`**, whatever its words are. The submit button of another form that posts is a `commit` when its words go on or name a value.
- **An answer to a cookie dialog** has only words of such an answer ("Accept all", "Zapisz ustawienia"), so "Agree and pay" is none. The text around the button must speak of cookies, and a link to a cookie page is not such a text. Outside a dialog, the part of the page that holds the button and that text must have no text about anything else than cookies and privacy, and the cookie text must have no answer button of its own. The same is true for a button that posts a form.
- **A button that books** ("Rezerwuj", "Book") has an unknown effect, because code cannot see if it opens a form or makes the booking. A link with an address and such a word is a `look`, unless its address has a word such as `confirm`, `cancel`, or `unsubscribe`. A link with no address gets the rule of a button.
- **A vote:** a button inside a question for a vote or a rating is a `commit`, unless it goes away or shows something.
- **A page with no `form` element** counts as one form: a personal field anywhere on it is "around" each button that is in no form. A form with only an email field and its own button is a newsletter, and it does not change the other buttons.
- **Always a `commit`:** a step on a field for a password, a payment, a name, an email address, a phone number, a postal address, or an identity (a date of birth, or the number of an identity document); a typed value that holds an email address or a phone number; a file upload; free text in a large field.
- **The model can only be stricter.** A click can have `sends: true`, and code then stops it. There is no value that makes a step less strict.
- **The model sees which steps stop.** The brackets of such an element have the word `stops`, or `careful` when a safe click can run it, so the model can look for a different way first.
- **A form in a frame of another site.** No step runs inside a frame. When a visible frame of at least 100 by 100 pixels has a field, the look shows it as the link `The form in a frame of <host>`. A click opens the address of the frame as a page. Code reads each frame for at most 2 seconds.
- **Known limits.** A button whose words are the name of a service or a place, and a button with no name, have an unknown effect with no reason of their own. A button in a language that is not in the lists too.

### The safe click

Decided in [decision 0158](../decisions/0158-form-actions-of-the-browser.md#how-the-block-works). A click whose effect code does not know (`unknown_effect`) runs while code blocks each request with which the page can send data.

- **Which clicks.** Only a click on a button or a link with the reason `unknown_effect`. A step with a known effect (`lasting_effect`, `sends_form`), a field, and a click that the model marks with `sends` stay a `commit`. So does each click on a page that holds a value in a personal field.
- **What code blocks.** `request-guard.ts` refuses each request that is not `GET` or `HEAD`, of each page, frame, and worker. `socket-guard.ts` stops the messages of WebSockets, and `open-sockets.ts` closes the sockets that are open. The other ways to send do not exist for a page of the engine `computer`.
- **How long.** From before the click until the browser closes, also while the page is [held](#the-open-page-of-an-errand). No code and no model ends the block earlier. At the send of a form, only the request of the tapped click can leave.
- **A request that the page keeps.** `kept-requests.ts` remembers each request that code stopped before it types the values of the send, and the gate of the send refuses it when the page tries it again. Only when the button of the card is also the button of the last safe click can the request of that click leave, one time.
- **When the page needs data to go on.** The model sees that the page tried to send data. When the page then stays the same, or the model says that the page cannot go on, the task ends as `needs_owner` with the reason `sending_stopped`. A page that goes on after a stopped request, such as one of its statistics, does not end that way. A request that a scroll sends does not count.
- **Which engine.** An engine says with `canStopSending` that it has the block. `browser-run` has none, so there an unknown effect ends the task.

## A form errand

Built in [#1258](https://github.com/kacperborowieckb/billy/issues/1258). A Browser Task with the input `form` brings a public form to its last step and gives a **Prepared Form**. It sends nothing. One code serves each kind of form: `src/prepared-form` and `form-errand.ts`.

- **Who can start it.** A job that the Owner asked for in the chat, and own work: a job of a Scheduled Task, of a watch, or a `research` job of a goal (`preparesForms` in the facts of the run, [decision 0165](../decisions/0165-a-form-of-own-work-becomes-an-errand-of-the-owner.md)). Own work prepares a form only when the words of the Owner show that they want it done. The message of its first card says which task, watch, or goal it is for.
- **What the site gets before the tap.** No Contact Detail and no free text of the Owner. The model of the task does not see them either: it sees only that there is a text. Code writes a mark in place of each known Contact Detail and of the text in the goal. A step on a personal field or a large text field is a `commit`, so it does not run, also when the page asks for it.
- **`prepare_form`** has the facts as exact quotes, the number of the last button, and the field for the text. Code takes a new look and refuses the move when:
  - a quote is not in the **settled text** of the page: its text with no crossed-out text and with no button, link, or box that is only an offer. So "19:00" on a free time is not a fact, and "Time: 19:00" is;
  - the last button is not a `commit`, or code does not know that it is the last step;
  - a box for marketing or an extra service is on.
- **What code reads itself,** and not the model: the host, the needed details by name, the other required fields, the terms, and the options that are on.
- **What the last page does not show.** Many sites do not repeat the choice on the last page, or the address does not hold it. Code reads both from the saved path, and the message says them outside the facts. `path-choices.ts` keeps the newest click with a number, typed number, and chosen option of each kind, but no box, because a click can also switch a box off. It names each one that no fact holds: "On the way I also chose "13" and "18:00". Check that before you finish." When the address stayed the same after a choice, the message also says that the link opens the page as it was before.
- **`anotherOption`** keeps the form and goes on to the next one, for at most three.
- **The stops.** A password, a code before the last step, a payment or a deposit, a date of birth or an identity number, a required file, and a proof that a person is there end the errand. Code finds them on the page of the form, also when the model calls `prepare_form`. The model can also call `hand_over` with the reason and a quote that shows it. A password is no stop when it is not required and the same form requires two or more kinds of contact details: that page also has a way for a guest.
- **The saved path** has each step that ran, with elements by kind, name, and position. No step with a value of the Owner can run, so the path holds none. It also says which clicks had the block.
- **What the Owner gets.** A ready form becomes a [Form Card](#the-form-card-and-the-send). When code can make no card, `form-message.ts` writes a message: the facts, the text, what is left to do, and the link. On a stop it gives the reason, the link, and what is ready. The model only places it in the result ([Background Jobs](background-jobs.md#pictures-and-the-form-of-the-result)). The message says when the place confirms later, and it never says that something is booked.

## The Form Card and the send

Built in [#1259](https://github.com/kacperborowieckb/billy/issues/1259), decided in [decision 0161](../decisions/0161-the-one-send-of-a-form.md). The code is in `src/form-send`. One code serves each kind of form.

**The card.** The model calls `offer_form` with the number of the form, and code writes the card.

- **What it shows:** the host, each fact, the text of the Owner in full, the choices of the way that the page does not repeat (also a day in words, such as "Tomorrow"), the options that are on, each value that is sent, and the terms that the tap accepts. It has one button for each option, at most three, and no refuse button.
- **When it ends:** after 7 days, or at the start of the offer when the model gives one that is earlier. The Owner then gets one message.
- **An offer with no calendar date.** When the offer is at a time and no fact, choice, or field shows a calendar date, or a day stands there only in words ("Tomorrow, 19:00") and no fact has the date, the card ends with the day on which Billy prepared the form, because the same page means another day after midnight. After that day there is no new card, and a tap sends nothing. The card also shows each line of the page with a calendar date.
- **When there is no card:** the sending is off, a required field has no known value, a detail is split over fields in a way that code does not know, a choice of the way has no clear name, or the card is too long. The Owner then gets the message with the link.
- **What can send it:** only a tap on this card. The gate gives `offer_form` the class `AlwaysAsk` with the Owner tap `BeforeEveryRun`, and the tool runs only with an approval that code marked as shown in a code card. No Grant, Script, or other Proposal can hold it.

- **After an earlier send.** When the job sent a form before, the card says so at the top. When that send is not confirmed, it says that a tap can make a second one.

**A missing detail.** `complete_form_details` takes a detail from a fact of the Profile that the model names. Code checks the value as the tool `contact_details` does ([Contact Details](contact-details.md#the-tool)). For the rest, code asks the Owner one time, and the job waits. It goes on when the Owner gives the detail in the chat. The card shows each value before anything is sent.

**After the tap** (`send-form.ts`), with no model:

1. Code takes the [open page of the errand](#the-open-page-of-an-errand), or it opens a new browser and repeats the saved path. A step that is not there any more ends the send.
2. It compares the page with the card: the facts, the terms, the options, the fields, and the host. A changed layout alone is no difference.
3. It holds the values: no request with data can leave the page. Then it types them and ticks the terms.
4. It compares again, and checks that each field holds what code typed.
5. It writes `send_started_at` in the row of the form. Only the first write counts.
6. It clicks one time. It closes the open connections of Chrome before the request leaves, because Chrome sends a form again by itself on a used connection.
7. It looks at the page for at most 10 seconds and writes the result.

**The results.** Code writes each message (`send-texts.ts`), and the model does not repeat it.

| Result | When | What follows |
| --- | --- | --- |
| confirmed | the new page says that it is booked or sent | nothing |
| request sent | the place confirms later | the message says that it is not booked yet |
| not confirmed | an error, a question, a request for money, a sentence that the time is taken, no known sentence, a dropped connection, or a restart after `send_started_at` | the message says where to check. Code never clicks again |
| a code | the page asks for a code that the site sent | code asks the Owner for it and enters it ([below](#the-code-that-a-site-sends)). When code cannot use that page, or the code signs in to an account, the message says that nothing is confirmed |
| changed | a fact, a term, or a field is different | nothing is sent, and a new card shows the page of now |
| ask again | the site did not answer in time, the browser was busy, a detail changed, the site asks one more question, or a restart came before `send_started_at` | nothing is sent, and a new card comes |
| failed | the form is gone, or a stop | nothing is sent, and the message has the link |

- **The hosts.** While code types, no request with data leaves. After the click, only the host of the card can get data. So a site that needs a request to a different host, such as one with a human check, ends with nothing sent.
- **Records.** The `FormSendEnded` Journal Entry has the host, the step kinds, the time of the tap, and the outcome. No Trace, Journal Entry, or log has a typed value, a full URL, or page text. The machine time writes a `browser_task` Usage row.

### The open page of an errand

Built in [#1261](https://github.com/kacperborowieckb/billy/issues/1261), decided in [decision 0163](../decisions/0163-one-errand-keeps-its-page-and-its-path.md).

- **What stays open.** When a Browser Task prepared a form and the sending is on, the machine stays on with that page for `browserPageHoldMillis` (15 minutes). `BrowserTaskQueue` holds it in the memory of the Personal Agent, also after the Job Turn ended. For the time of the hold, `keepAlive` of the Agents SDK rings an alarm each 30 seconds. Without it, Cloudflare removes a Personal Agent with no request from memory after about 5 minutes, and the page is lost with it.
- **Who gets it.** A tap on the card of exactly that form, and a change in words of the same job when the errand has the same start page, language, and time zone (`held-page.ts`). Each other task closes the page first and does not wait for a tap.
- **A tap** runs steps 2 to 7 above on the open page, with the same compare. When the form is not on the page any more, or the page gives no answer in 30 seconds, code closes it and repeats the saved path, with no model. After `send_started_at`, code never goes to a second page.
- **A change in words** starts with a look at the open page, and the model reads that its choices are still there (`take-over-page.ts`). It can go back, use a link, or open the start page. The new form keeps the full path from the start.
- **When it closes:** after the hold time, after a send (but not while the page [asks for a code](#the-code-that-a-site-sends)), at a Stop, at each other end of the job, at a Forget, for another task, and at a restart of the Personal Agent. Code asks each second if the job still runs, and closes the page when it gets no answer.
- **Cost.** The time of the machine with the hold is one `browser_task` Usage row at its end, with the Event id of the Job Turn that opened it. A full hold costs at most about 0.05 USD.

### The next step

When nothing fits the wish, and after a form is sent and confirmed, Billy does or offers the one step that helps this Owner most now, and nothing when nothing helps. When a time or a table is not there, the job knows from the `not_found` result what the site has in its place. The instruction (`nextStepRule` in `job-turn-context.ts`) gives this principle and no list of steps. A picture comes only when the Owner needs to see it to choose or to trust the result. Each change of the next step has its usual Approval.

### The code that a site sends

Built in [#1265](https://github.com/kacperborowieckb/billy/issues/1265), decided in [decision 0164](../decisions/0164-the-code-of-the-owner-never-reaches-a-model.md). After the tap, some sites send a code and ask for it on the next page.

- **The question.** Code finds the one code field and its one button on the host of the card (`code-page.ts`), holds the page for a new `browserPageHoldMillis`, and asks the Owner for the code. The job waits and cannot end.
- **The message with the code.** `receive-in-agent.ts` takes the code out before the Personal Agent stores the message (`owner-code.ts`, `code-in-message.ts`). So no store, Trace, Journal Entry, log, or model request has it. A message with only the code makes no Turn. Other words go to the model with a mark in place of the code.
- **A number that is not clear.** When the message has more than one possible code, or a number with no word about a code, code enters nothing. The model gets a mark that asks the Owner to send the code alone. A date, a time, an amount, a phone number, and the address of a page or a mail stay as they are.
- **The entry** (`enter-code.ts`): code looks at the open page, checks its host, holds the values and the code, types the code, and clicks one time. Only the host of the card can get data. The guard refuses each request that the send of the form already made, so the form cannot go out a second time.
- **The endings.** Code writes each message (`code-texts.ts`):

| What happens | What the Owner gets |
| --- | --- |
| the site confirms | the words of the site |
| a wrong code | one new question, with a new hold time |
| a second wrong code | not confirmed, with the link |
| no code in the hold time | not confirmed, with the link |
| the page is gone: another task, a Stop, or a restart | not confirmed, with the link. Code does not send again |
| the site says nothing clear about the form after the code, for example only that the phone number is confirmed | not confirmed, and where to check |
| a code after the end | code did not use it, and the link |

- **A code that signs in** still stops the errand: a password field, or new words about a login, a registration, or an account on the page. Code checks it again before each entry.
- **Records.** `background_job_form_codes` has one row for each open question: the job, the form, the host, the link, the end time, and the number of questions. It has no code. The Journal Entry `FormCodeEnded` has the host and the outcome.

### A change in words before the tap

Built in [#1260](https://github.com/kacperborowieckb/billy/issues/1260), decided in [decision 0162](../decisions/0162-words-withdraw-a-form-card-before-the-job-looks-again.md).

- **What happens.** The Owner writes "one hour later" while a card waits. Code withdraws the card in the transaction that keeps the words (`steer-job.ts`, `withdraw-form-cards.ts`), and the job wakes. It looks for the new option and sends a new card. This can happen many times in one job.
- **One send or one withdrawn card.** The tap and the words change the same row of `pending_approvals`, so only one of them wins. A tap on a withdrawn card sends nothing. Words that come during a tapped send wait in the inbox until it ends. If it sent nothing and made a new card, the words withdraw that card.
- **The new look.** `run_browser_task` with `form.changes` goes on from the [open page](#the-open-page-of-an-errand), or it starts where the last form started, and the browser gets what that form holds as Untrusted Content (`form-to-change.ts`). Code sets the goal: exactly the words of the Owner that no ready form holds yet, so the gate of a goal after outside text holds. When these words hold a private word of a goal, code does not send them, and the model must give a part of them with no private word. The model cannot start on another page of the same site, unless the Owner wrote that address in the new words. When the model leaves the number out and its own goal would be refused, code takes the last ready form. The Job Turn sees which words are new, so it does not add the same hour two times.
- **The same form again.** When the words change nothing in the form, `offer_form` with its number makes a new card.
- **No end before a new look.** The words withdrew the last card, so a text about the old form tells the Owner to tap a card that is closed. When no form holds the new words yet, code refuses `finish_job` one time, with a text or with none, and says what to do: prepare the form again, offer the last form again, or place only that form when the Owner no longer wants it (`words-without-form.ts`). After that, the job can end with words that say why. When it ends with only the withdrawn form, code says that nothing was sent (`dropped-form-text.ts`), so a change that the model took for a refusal never ends in silence.
- **Which errand.** A reply to a card belongs to the job of that card, and code holds that (`replied-form-cards.ts`). With no reply, the chat model sees each open card with the id of its job. When the words fit more than one, Billy asks, and no card changes. With the answer to that question, the model sets `withMessageBefore`, and code also passes the message before it, but not a message that a job already has.
- **A refusal.** "No, leave it" stops the job of the card. The job sends nothing more.
- **Own work.** A job of a Scheduled Task, a watch, or a goal takes the words in the same way. When the Pause or the daily Budget holds it, the chat model is told so, and Billy says when the job goes on.
- **A yes is not a tap.** No text sends a form. After a bare "yes", Billy says that the button sends it.

## Pictures

Decided in [decision 0139](../decisions/0139-billy-picks-the-form-of-a-job-result.md).

- **The model marks a page.** Each move can have `show`: a comment of at most 300 characters. Code takes a picture of the page before the step runs and adds the link. A picture that could not be taken or kept does not end the task, and the model reads that it failed. The model sees the list of the pages that it already showed. Code never keeps the same view (text, element states, and picture) twice.
- **The closed choice.** The job gives the browser `pictures`: `when_useful` (the default), `asked`, or `follow`. With `follow`, code sends each picture at once. A Goal Job gets no pictures (`none`).
- **The end page.** Code keeps the picture of the last look when the task marked no page, when `finish` has `show`, and when the task ended as `blocked` or `needs_owner`. Without a comment, code writes the caption (`Source: <url>`).
- **Billy places them.** The output of the task lists the number and the comment of each picture. The comment is Untrusted Content. How they reach the Owner is in [Background Jobs](background-jobs.md#pictures-and-the-form-of-the-result).
- **The current screen.** `BrowserTaskQueue` holds the browser that is open now, its job, and the step that runs. A press on **Show me** and `background_jobs` op `show_screen` take a new picture of it with the line `I am on <host> and I am <step>.` and the link. The picture comes from `BrowserSession.picture`, which takes no look. So the task goes on, and its next step sees the same page and the same numbers. When the page changes while the picture is taken, code takes one more. When it changes again, there is no picture. After a request in words, code takes the picture again when it sends it, so a Turn that restarted never sends an old one. When the page closed before that, the Owner gets the text of a job with no open page. When no page is open, there is no picture.
- **Refused pictures.** When the Channel refuses a picture or an album, the Owner gets the comments and links as text.

### The pictures of the live view

Decided in [decision 0171](../decisions/0171-the-live-view-of-a-browser-task.md). The view itself is in [Background Jobs](background-jobs.md#the-live-view).

- **Which page.** `BrowserTaskQueue` holds the page that the live view shows and what the job does on it (`showLive`, `liveBrowser`): during a Browser Task, on the [open page of an errand](#the-open-page-of-an-errand) that waits for a tap or a code, and during the send of a form. The page goes out of the view before it closes. A viewer starts no machine and does not change the time of the hold.
- **A new picture.** `BrowserSession.nextPicture` gets the id of the last picture and waits for a different one, for at most 2 seconds. It takes no look, so the task sees the same page and the same element numbers. `page-watch.ts` takes the pictures in a DevTools session of its own, one at a time for all viewers, and at least 250 ms apart. Two pictures with the same bytes are the same picture, and the answer then has none.
- **A picture that hangs** is given up after 3 seconds, and the next one uses a new session. Chrome can leave a request with no answer while a page starts.
- **The guard stays.** On an Excluded Site there is no picture.
- **No copy.** A picture of the live view is in no File, model request, Trace, Journal Entry, or log. It can show the Contact Details and the code that code types in the form.

## When a site or the connection stops Billy

- **Each ending has a reason and a link.** Code writes the reason text. For a failed task, the link is the last address of the task.
- **A block ends the task as `blocked`.** `page-problem.ts` finds it from the look of a page with less than 1,500 characters of text: `challenge` (the page or its address asks for proof that a person is there, or the page only says that it checks the visit) or `block_page` (the text or the status, such as 403, refuses the visit). The words and the address come from the [check screen rule](#the-check-screen-rule). The model can also end with `blocked`. A page that hides its check in a frame of another site shows as `block_page`, so that text names both.
- **Billy does not try to pass a block.** Code ends the task as `challenge` before a click on an element such as "I'm not a robot". The task does not try the site again, and the result tells the model of the job not to look at the site with another tool.
- **A late page counts as open.** Some sites answer with a block status and then show the real page. Code looks again each second for at most `browserLatePageWaitMillis` (8 seconds, the same time that a step waits for a quiet page) before it calls a page blocked. While it waits, a page with no text is a page that still loads, so the wait goes on. Billy only waits: it clicks nothing on a check screen.
- **An excluded site** is a site that Billy does not automate, because its terms do not permit it. The Instance setting `BROWSER_EXCLUDED_SITES` is a list of domains, and it starts with the domains of Amazon. A domain includes its subdomains. An empty list is permitted. A missing or wrong list fails each Turn, as a wrong `BROWSER_ENGINE` does.
  - A start URL on such a site starts no browser. The task ends as `blocked` with the reason `excluded_site` and the link.
  - The engine refuses each request to such a site, also of an image or a frame. So a link, a redirect, a script, or a new window cannot open it in the middle of a task. When the page itself leads there, the task ends in the same way, with the link to the refused page. After [a block with no text of a site](#a-block-with-no-text-of-a-site), the link is the address that the task was sent to.
- **After a dropped connection**, the task opens the last address in a new browser and takes a new look, one time. The model sees that typed text and cookies are gone, and `found` still needs quotes from the new look. A second drop, or no new browser, ends the task as `failed`.
- **An error page is not an answer.** When the model finds no answer on a page with an error status, or on a page that did not open, the task ends as `failed` with `page_error` or `page_unreachable`, not as `not_found`.

### A block with no text of a site

A site can stop a task at its first page, before a model read any page. The result then holds no text of a site, so the job does not count as a run that read outside text ([#1322](https://github.com/kacperborowieckb/billy/issues/1322)). A search or a new browser goal after it runs as before it.

- **When.** The task ended as `blocked`, and code found the block before the model of the browser got a page or a step on a page, in a run with the Trust Level `owner`. A task whose model read a page counts as outside text, also when that page only looked like a block page to the model. A task that changes a form (`form.changes`) counts too, because its model knows the text of the earlier form. So does each task of a run that was `untrusted` before the call, and each task of a [Part](background-jobs.md#parts), because a site can choose the address that such a run opens, for example in a search result.
- **The address.** A site can write text in an address, for example in a redirect. So code replaces the final URL with the address that the task was sent to: the start URL, or the first address that the browser opened by itself. The job, the picture, its File, the message about a form, the history, the Trace, and the Journal get this address.
- **The Owner** gets the reason, the picture, and the full link to that address. It leads to the same page in their own browser.
- **The next steps of the job.** Code keeps with each picture whether its comment and link can hold text of a site (`holds_site_text`). A later Job Turn reads the caption of a block with no such text without a marker, so the picture does not make the job `untrusted` later. Each other picture has the marker and makes the job `untrusted`, also when a reset lost the result of its task.
- **How the gate knows.** The gate reads no outcome. Code leaves out the Untrusted Content marker only in such a result, and each quote, answer, comment, and fact of a page always has the marker.

### The check screen rule

A check screen is a short page that a site shows in place of its content: "One moment, please...", "Please wait while your request is being verified", "Verify you are human", or "Access denied". `checkScreenOf` in `page-read/check-screen.ts` is the one rule for it. The Browser Task and `read_page` use it, and so does a page watch ([Page read](mcp-connections.md#page-read)).

- **Only a short page.** A page with 1,500 characters of visible text or more is never a check screen. For `read_page`, visible text has no front matter, no image, and no link target.
- **A sentence that only a check screen has counts at each place**, such as "Your request is being verified" or "Verify you are human by completing the action below". An address with `/captcha` counts too.
- **Words that a normal page can also use count only in the opening**: the title and the first two lines with text. There, a request for proof that a person is there counts, and so does a line that starts with "Just a moment", "One moment, please", "Access denied", or "You have been blocked" and then ends or goes on after a punctuation mark. "Access denied errors" does not count. So a contact page with a captcha field at its end is a normal page.
- The status is not a part of this rule. Each tool adds its own rule for it.

## Limits

The look-ups with the real model of [#1086](https://github.com/kacperborowieckb/billy/issues/1086) and [#1105](https://github.com/kacperborowieckb/billy/issues/1105) set these limits. The records are [the first look-ups](../verification/agent.md#look-ups-with-the-real-model) and [the cost of a move](../verification/agent.md#the-cost-of-a-move).

| Limit | Value | Numbers from the runs |
| --- | --- | --- |
| Moves in a row with nothing new | `browserTaskMaxMovesWithNothingNew`, 10 | The longest such row in a task that then went on well had 7 moves: a late popup covered each button of the page. A usual look-up has 0 to 3. |
| Time of one task | `jobTurnTimeLimitMillis` minus one model call timeout, 4.5 minutes | A task ran for 7 to 42 seconds from its first look. The Owner waited 37 to 72 seconds for the full answer. The slowest task with 20 moves ran for 210 seconds. |
| Money of one job | `jobCostCapUsd`, 0.5 USD, or the daily Budget | With Haiku 5.5 a move costs 0.0005 to 0.003 USD, and a task 0.003 to 0.029 USD. With Sonnet 5.5 a task cost 0.044 to 0.39 USD. The machine is at most 0.20 USD for an hour. |

- **Time and money are the limits of the job.** Only the count of moves with nothing new belongs to the task.
- **The number of moves is a goal, not a limit.** A usual look-up needs at most 10 moves. A search from the home page of a site and a form need more.
- **The cost in a Goal Job.** With Haiku 5.5, the [Self-started Budget](schedules-and-proactivity.md#budgets) of a day pays for some Browser Tasks. When it is used up during a task, the task ends, and the job [waits for the next local day](background-jobs.md#the-budget-wait).
- **The cost comes from what the model reads.** A move reads 5,000 to 15,000 tokens: about 3,500 of fixed text, and else the page view and the steps so far. The page view is 17% to 66% of the characters. A picture goes to the model only when the page has no text.

## The Browser Engine

- **One contract.** `BrowserEngine` opens a browser session for a visitor (the locale and the time zone). A session gives a look and runs one step. The end of the session closes the browser. The engine also states its price for an hour, the reasons with which it can fail, and whether it signs its requests.
- **One setting.** `BROWSER_ENGINE` is `computer` or `browser-run`, and nothing else changes with it. A missing or unknown value gives an error with the name of the setting and the permitted values. It never falls back to an engine. Each Turn reads the setting with the other settings of its environment, so a wrong value fails each Turn, as a wrong `WEB_SEARCH_PROVIDER` does. `pnpm control doctor` finds it before a deploy.
- **One driver.** Code in the Worker controls both engines through the Chrome DevTools Protocol. An engine only starts, connects, and stops a Chrome.
- **The setting for sends.** `BROWSER_FORM_SENDS` is `on` or `off` for the Instance. With `off`, Billy still looks things up and prepares forms, and gives the link in place of a card. A card from before does not send. A missing or unknown value fails each Turn, as a wrong `BROWSER_ENGINE` does. An engine that has no block (`canStopSending`) never sends.
- **Excluded sites.** An engine gets the list of excluded sites when code makes it, and it opens none of them. No caller can go around the list.
- **No headers in the contract.** No caller reads or sets a request header. What a browser tells a site about itself stays inside its engine, so a Site Identity can come later with no change of a caller.
- **Language and time zone.** Both engines show the language and the time zone of the Owner to a site. The computer starts its Chrome with them. `browser-run` sets them, with the `Accept-Language` header and a window of 1366 by 900, on its tab. It keeps the user agent of Browser Run.

## A look

- **Content.** The address, the title, the HTTP status, the visible text, the numbered elements, and a JPEG screenshot only when the caller asks for one.
- **Visible text.** Text that a person cannot see (transparent, hidden, cut to one pixel, or outside the start of the page) is not in the look. Crossed-out text and the text of a disabled element are between `~~` marks.
- **Elements.** Each element has a number, a kind (`link`, `button`, `field`, `checkbox`, `radio`, `select`, `file_upload`), a name, and its states: `enabled`, or `disabled` and `crossed_out`, and also `selected`. A select has its options with their states. A field has its value. A password field never has one, also not as its name. A radio button or a checkbox with a crossed-out label is crossed out.
- **Elements with no name or no listener of their own.** An arrow that is only an icon gets a name such as `icon chevron right`. The short cells of a table with one click listener are buttons, and so is a day that listens inside a `label`. An element with a class such as `selected` is selected.
- **Settled text.** `settledText` is the text with no control that only offers something. `asksHumanProof` says that the page shows a CAPTCHA. A field has the number of its form and says if it is required.
- **Personal fields.** `asksFor` names the personal data that a field asks for: `password`, `code`, `payment`, `name`, `email`, `phone`, `address`, or `identity`. `tapReason` says why a step on the element needs a tap ([the class of a step](#the-class-of-a-step)). Code finds them from the type, the autocomplete value, and the words of the field, in some languages.
- **Page text is from a stranger.** The caller must treat each string of a look as Untrusted Content.

## A step

- **Steps.** `Open` (an `http` or `https` address), `Click`, `Type`, `Choose`, `Scroll`, and `Back`. After a step, also a failed one, the engine waits until the page is quiet for 1 second, for at most 8 seconds after the page is ready. A request that is still open after this wait does not hold the next step.
- **Real input.** A click is a mouse press at the place of the element in the window, after the page scrolled to it and stopped. It fails when another part of the page covers the element, and the failure names the elements of that part. When the scroll moved a box that a person cannot scroll, such as a row of times with arrows, code puts that box back after the click (`undone-scroll.ts`), so the row shows the place that the page chose. Typing empties the field and then sends one key press for each character, so a field with suggestions shows them. A line break or a tab in the text becomes a space, so typed text can never send a form or move to a different field.
- **Back** skips a page that did not open.
- **Numbers belong to the last look.** They end after each step, so each step needs a new look. A step on a number that the last look does not have, or on an element that changed since the look, fails with `element_not_found`. A disabled element or option fails with `element_not_usable`.
- **One tab.** A page that opens a new window opens in the same tab. Downloads and permission questions of the browser are refused. Code closes each dialog of a page with "Cancel". The one exception is the question if the browser can leave the page: code accepts it, because else the page can hold the task.
- **Failures.** Each failure has one fixed reason: `engine_unavailable`, `rate_limited` (only `browser-run`), `connection_dropped`, `timed_out`, `page_unreachable`, `element_not_found`, `element_not_usable`, `no_earlier_page`, `command_refused`, or `excluded_site` (with the refused address).

## The Owner Computer

- **One for each Owner.** The Durable Object `OwnerComputer` has the Owner Id as its name and controls one container. Two Owners never share one.
- **A new machine for each session.** The machine starts when a session opens, and code destroys it with its disk when the session ends, also after a failure. A session can stay open after its task for [one errand](#the-open-page-of-an-errand). So each session starts with a new Chrome profile. A second session of the same Owner waits until the first one ends. When its caller stops, a waiting session ends at once and starts no machine.
- **No secret.** The machine gets two values from Billy: the time zone and the language. It has no key, no binding, and no code of Billy that decides something.
- **The sandbox.** Chrome runs with its own sandbox on, as a user without root rights.
- **The connection.** The Durable Object holds the connection to Chrome in its own running call for the full session. Each 20 seconds it tells the machine to stay on for 60 more seconds, so a page with no requests stays open, and a machine with no running call stops by itself.
- **No machine stays.** The session ends when its caller closes it or is gone, for example after a restart of the Personal Agent. Then code destroys the machine. After a restart of the Durable Object itself, the Personal Agent sees that its call ended and asks for the destroy of the machine at once. If that fails, the stop after 60 seconds applies, and the next session destroys a machine that still runs before it starts its own.
- **Forget and the end of an account destroy it.** `destroyMachine` ends the running session and each waiting session of that Owner, then destroys the machine. Each Forget has the open step `destroy the Owner Computer`, which first ends each Browser Task of the Owner, so that no task opens a new browser after the Forget. The [deletion of an account](invites.md) does it in the step `personal_agent`, before it deletes the storage. A machine that does not stop keeps the step open, and code tries again. Code reaches the machine only by the Owner Id, so no other Owner is affected. The Durable Object of an Owner stores nothing. Cloudflare keeps a row with the Owner Id and the state `inactive` in its list of container instances.

### The snapshot with Chrome

- **One snapshot for all Owners.** Each machine starts from the same machine snapshot: a Linux of Cloudflare with Chrome installed. It is made in a machine that no Owner used, so it holds no Owner data. No Docker and no image of ours is necessary.
- **Who makes it.** The object `chrome-snapshot-keeper` of the class `OwnerComputer`. It belongs to no Owner. It stores the id of the snapshot, the commands that made it, and the time. Two callers at the same time get the same snapshot.
- **When.** When a session needs it and there is none, when setup asks (`POST /operator/chrome/prepare`), and in the hourly cron when it is older than 7 days. So Chrome is at most about a week old. New commands in a new version of Billy also make a new one. The making takes about 70 to 100 seconds.
- **A lost snapshot.** When a machine stops before Chrome answers, the session asks for a new snapshot and tries one time more. A second failure ends with `engine_unavailable`.
- **A failure to make it** in the weekly renewal keeps the earlier snapshot. When there is no snapshot, or a new version has new commands, a look fails with `engine_unavailable` until one is made. The cron tries again each hour.

## Known limits

- When the Personal Agent restarts during a task or while it holds a page, the machine stops but its time is not in Usage.
- With `browser-run`, a session that a restart cut ends by the idle limit of Browser Run, not by code.
- A Forget of any item also ends each Browser Task that runs or waits at that moment, with each engine. The job gets a failed task with the reason `stopped`.
- The content of a frame from another site is not in a look. A look gives only a link to such a frame, when it holds a form.
- Code sees only the fields of a page that say what they ask for. A personal field with other words, or with none, does not make a near button a `commit` step.
- Before the run reads text from outside, the model writes the goal freely, and it can put a fact from a Note in it that is not a contact value. The tool description says not to. No page can ask for it at that point.
- When a page shows the same time as free on one day and as crossed out on a different day, the quote of the time alone passes. The model must quote the day and the time together.
- A permission question of the browser is refused in the engine, so it never ends a task as `needs_owner`.
- A Page can hide what a button does ([0129](../decisions/0129-the-browser-task-and-its-step-classes.md)). The task holds no private data, so the effect is small.
- Code knows a block page from a list of English and Polish words, the address, and the status. An unknown form of a block page with status 200 goes to the model, which can end with `blocked`. `read_page` gives such a page as a normal page.
- A short real page with the words of a human check in its title or its first two lines counts as a check screen. A check screen that has them only lower, in an unknown sentence, goes to the model.
- `read_page` does not use the list of excluded sites. Only the notice of a blocked task tells the model not to use another tool.
- Chrome can open a network connection to the host of a link in advance. It sends no request to an excluded site.
- The search field of a site that also takes the name of a person, such as "specialization or last name", counts as a field for a personal name. A step on it ends the task as `needs_owner`. The filters and the result pages of such a site work.
- The screenshot shows one window of the page. An answer from a lower part of the page is not in the picture.
- A list that loads its details on a scroll can show only the first results. The notice of a `found` task tells the model never to say that there are no others.
- With `browser-run`, some sites that open with `computer` give no answer, for example the ticket search of PKP Intercity. The task ends as `failed` with `timed_out`.
- A page that changes by itself, such as one with a clock, looks new after each step that ran. There, only a failed step counts as a move with nothing new, and the time and the money end the task.
- There is no step for the Enter key or for a file upload.
- When Chrome refuses a command that prepares a new frame or worker during the block, code only writes a warning. HTTP requests stay blocked, but that part could send a WebSocket message. It holds no value of the Owner.
- One free time on a page, as a button with no other of its kind, counts as chosen in the settled text, because sites also show a chosen value as such a button.
- A form can draw its boxes for the terms as plain buttons, as `mojstolik.pl` does. Code cannot tick them by name, so it makes no card. The message names them and gives the link. The model does not click them, because their words stop a step.
- A page can mark a choice only with a color or with a class of its own. Code does not take that as a choice, so the choice is no fact, and the message names it as chosen on the way.
- Local development runs with containers off, so there `computer` fails with `engine_unavailable`. Use `pnpm control browser` ([Browser](../verification/agent.md#browser)).

## Deploy

[Deploy the Owner Computer](../verification/agent.md#deploy-the-owner-computer) says what a deploy needs.

## Why

- A Chrome with its own computer opened 19 to 22 of 23 everyday sites, and Browser Run opened 18 ([0128](../decisions/0128-the-owner-computer-and-the-browser-engine.md)).
- A new machine for each session is the simplest way to a clean browser, and signing needs a new profile later ([0130](../decisions/0130-site-identity.md)).
