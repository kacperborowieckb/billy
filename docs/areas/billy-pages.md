# Billy Pages

The rules that are true now for Billy Pages: pages that Billy makes for the Owner, with current values. The full design is spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). Terms follow [CONTEXT.md](../../CONTEXT.md).

Built: the page renderer, the first kit, and the bench ([#1164](https://github.com/kacperborowieckb/billy/issues/1164)); a page of the Owner's records that opens live in Telegram ([#1165](https://github.com/kacperborowieckb/billy/issues/1165)); the page screen and the Pages list in the app ([#1167](https://github.com/kacperborowieckb/billy/issues/1167)); sources from connected services and Reminders ([#1168](https://github.com/kacperborowieckb/billy/issues/1168)); a page from the research of a job, with its date and Update ([#1169](https://github.com/kacperborowieckb/billy/issues/1169)); Billy's look at the picture ([#1166](https://github.com/kacperborowieckb/billy/issues/1166)); dated copies as a PDF, a picture, or a CSV ([#1170](https://github.com/kacperborowieckb/billy/issues/1170)). Also built: "Ask Billy about this page", changes in words, undo, and delete ([#1171](https://github.com/kacperborowieckb/billy/issues/1171)); the form of an answer and the offer of a page ([#1172](https://github.com/kacperborowieckb/billy/issues/1172)).

## Which form, and the offer of a page

The instructions give the goal and the reasons, and no list of cases. No code chooses the form. The rules are in `apps/agent/src/personal-agent/answer-form-rule.ts`.

- **The form.** `answerFormRule` says to choose the form with the most value for the Owner: words, a picture, a page, or a file. Words are the usual form. A form that the Owner names wins. The rule is in the system text of each run that has `billy_pages`, and in the instructions of each job. A page with facts from the web needs a job, so the chat starts one before it searches, and the context of each step of a job that can make a page ends with the choice of the form. A goal job has no `billy_pages`, so its text has no rule for a page.
- **A request needs no question.** When the Owner asks for something and a page is its best form, Billy makes the page at once.
- **The offer.** With no request, Billy can offer a page in one sentence that says what the page would show. He makes it only after a yes, and the instructions tell him to offer the same page one time. Code keeps no record of an offer: Billy sees only the messages in his context, so a later Brief can repeat an old offer. The offer has no button, because a page changes no record and `billy_pages` can be no action of a Proposal.
- **In a Proactive Turn** the offer goes only into a message that Billy sends for another reason, so the proactive gate and the Budget hold with no new way to send. Such a run has no `billy_pages`, so it cannot make a page. The run of a Brief gets the sentence that makes the offer its suggestion (`briefRunPromptWith`). The stored prompt of a Brief holds no such sentence: it is the Brief prompt of code, or the wish of the Owner for its content. While the first setup is open, its one question ends the Brief, so an offer can wait for a later one. The yes of the Owner comes in the chat, and Billy makes the page there.
- **The design.** The description of the tool says to design each page for its own question, with the most important thing first, and not as a list of equal number tiles. It tells Billy to read the Notes, the Reminders, the Routines, and the connected services first, and it has one example of a page with two sources (`examplePage`). A test runs the example, because the model copies it closely. [The look](#the-look) refuses a generic page.
- **A typed fact in a Script** is a typed number too. Code refuses it when the Script returns it as it is typed, and refuses each typed day of the future, because no record of the past has it. The numbers 0 and 1 and a day in the year 9999 are permitted, because a Script counts and sorts with them (step 2 of [Make a page](#make-a-page)). Code does not find another typed fact that the Script changes or only computes with. A target in an expression of a query has [its own rule](#a-typed-target-in-a-query).

## Make a page

The code is in `apps/agent/src/billy-page`. The tool `billy_pages` has the ops `make`, `list`, `read`, `send`, and `change`, in the chat also `prepare`, `copy`, and `delete`, and in a job also `update`. It is in each chat run and in each job of the Owner, in the ability group "Pages". Its call class is `Read`: a page only shows records, changes none, and reaches nobody but the Owner. The ops `change` and `delete` change a page that is there, so they are `Undoable` ([below](#change-a-page)).

Billy finds pages with the op `list` ([#1205](https://github.com/kacperborowieckb/billy/issues/1205), `list-pages.ts`). It takes `words`, `all`, and `offset`, and gives the pages with the last used first and `total`, the number of all that match.

- **Words** match the names. A search keeps the names that have the most of its words, with no regard to accents, and a word also finds a longer word that starts with it (`withMostWords` in `@repo/contracts/word-search`). The app uses the same search.
- **The limits.** A list has 5 pages, as a search of Notes or Files has. With `all`, one call has up to 50, as in a list of Tracker entries. It is not the 20 of a search: a row is short, and a set such as "all but one" must reach each page inside the 8 steps of a chat Turn. Billy does not choose a number, because he would then take more than a few for a general request. When more pages are there, the result says how many and how to get the rest.
- **What Billy sends.** For a named page or subject, only the pages that match. For "my pages", the few that were used last, with one sentence that says how many more there are and that the app shows all of them. All cards come only when the Owner asks for all.
- **Code holds this limit** ([#1212](https://github.com/kacperborowieckb/billy/issues/1212), `card-asked-for.ts`), because Billy copies what an earlier Turn did. The op `send` gives one Turn, or one job, at most 5 cards. The cards of `make` and `change` count, and code never refuses them. One more card comes only when one of these stands in the words of the Owner:
  - the name of the page, or
  - `askedWith`, one word that Billy takes from the message, in any language, and that means all or the rest, or that names this page.

  A Turn with no words of the Owner has no more than 5. In a job, the words are its goal. The refusal says how many more pages there are. `list` with `all` has no such limit, because a delete of a set needs it.

- **Known limits of `askedWith`.** Code knows only that the quoted word stands in the message, and not what it means, so a wrong word, such as "pages", also passes. In a language with no spaces between words, one word inside a sentence is not found.
- **What a list reads.** Only the fields that it shows, and not the layout. It reads the sources only of the pages in the result, to name the connected services behind them (`ownAccounts`).

The sources come before the layout. `prepare` stores nothing and needs only `request`. Code answers with the facts (`page-facts.ts`): the Notes that match the words of the request, the id and the exact fields of each Routine with the names of the values that a query gives, and what each ready connected service holds with its reviewed tools that read. When a chat run calls `make` with no `prepare` and the page is refused, the first refusal has the same facts, one time in a run (`facts-of-run.ts`). So a page that passes at once needs no more steps. The facts also name 5 pages that the Owner has, so that Billy changes one of them in place of a second page on one subject: first the pages with the most words of the request in their names, then the ones that were used last. When more are there, the facts say how many and that the op `list` finds them. The name of an untrusted page is left out, and its id is there. The facts have the Trust Level of the Notes and the Routines, and the Turn is linked to them, so a Forget reaches it. Reason: without them, Billy guessed the names of the fields and drew a page before it knew the target.

Before the steps below, `make` checks the connected services (`left-out-services.ts`). Each service that is ready is read by a source, was read by the job of a page with a `research` source, or stands in `servicesLeftOut` with one of three reasons: it holds nothing for this page, the Owner left it out, or its read failed. "Not read yet" is no reason. Else code refuses the page and names each service with what it holds, because the Owner takes a page for complete. A failed read is a claim that code checks: the Journal must have a failed read of that service in this Turn or in this job, else the page is refused. A read that waits for the tap of the Owner did not fail. The two other reasons are claims of Billy that code cannot check, so [the look](#the-look) judges them.

The result of `make` tells Billy to name in the reply each connected service that gave nothing, and why ([#1197](https://github.com/kacperborowieckb/billy/issues/1197), [#1190](https://github.com/kacperborowieckb/billy/issues/1190)): its read failed, it is not ready, for example because it needs a new sign-in, or Billy judged that it holds nothing for this page. So the Owner can correct a wrong judgment. Code finds a service that is not ready itself. It asks for no reason and refuses no page for it, because no repair can read the service. Only when the Owner left the service out is it not named. The facts of `prepare` have these services too. A page of a job names a service when each read of it in the job failed. The op `change` names no service, because the reply to the `make` of the page named them.

`checkedVersionOf` in `make-page.ts` does steps 1 to 4 in order. It is the one way to a new version, so a new op that writes a version calls it too. A refusal gives Billy the reason, stores nothing, and sends no card. It tells Billy to correct all of it and to make the page again now, in this Turn, with no question to the Owner. The connected services, the number check, the typed days and targets of the sources, the days after today, and the number of Scripts are checked together, so one refusal names all that is wrong there. An incomplete `make` names each missing field:

1. **The number check** (`typed-numbers.ts`). A digit that a person can see in the layout or in a label is refused ([decision 0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md)). Digits directly after a letter are part of a name.
2. **The freeze and the read of each source.** Code freezes each service read, then reads each source. Each one must answer. A new Script that returns a text with a digit, or a number under its own name, exactly as it is typed in the Script is refused, and so is a new Script with a day after today (`typed-script-values.ts`): the fact belongs in a record. A page has at most as many sources with a Script as a Turn has Script runs (`maxScriptRunsPerTurn`).
3. **The picture.** Browser Run draws the page body at phone size. The problems that the renderer reports refuse the page. For an unknown value and for a wrong type, the refusal lists the names that the sources gave, such as `reps.amount` for an amount with a unit. The refusal can quote a value, so it has the Trust Level of the values, and the Turn is linked to their records. The browser time is a Usage row with the task `page_picture`.
4. **The look** ([below](#the-look)).
5. **The store.** The page, its first version, and its first values are written in one transaction. Then the picture is kept.

### The look

Billy sees each new version before it is stored ([decision 0149](../decisions/0149-billy-looks-at-each-page-before-he-stores-it.md)).

- **The pictures** (`look-before-storing.ts`). The first picture is the first phone screen, which is also the picture of the card. The renderer tells the height of the page, and code draws the rest of the page screen by screen, at most `maxPagePhoneScreens` (8) pictures. The last picture has only what is left, so no part of the page is in two pictures. A longer page gives its first screens and its last one, and the look is told so.
- **The call** (`look-at-page.ts`, `page-look-prompt.ts`). One model step with the Model Task `page_look` gets the pictures, the name, the words of the Owner in this Turn (the goal, in a job), and `request`, the field of `make` with what the Owner wants to see. The words come first, because Billy writes `request` and can make it too narrow. For a new page with a left out service, it also gets the names of the connected services that the page reads, and for each left out one what it holds and the reason that Billy gave. A service with a failed read is not named, because no repair can add it: the reply tells the Owner. It answers with `report_look` and a list of problems: broken, unreadable, wrong for the request, generic, totals with no target for the question how something goes, a time as a decimal number, a plan as one block of text, or a left out service that is mainly made to hold what the Owner asked for, such as the calendar for a week. One service for a thing is enough.
- **A repair.** A problem refuses the page. Billy gets the text of the problems, with the Trust Level of the values, and makes the page again. `maxPageRepairsPerRun` (2) limits the repairs of one chat Turn or of one whole job. `refused-looks.ts` counts them from Usage and the stored versions. The refusal says how many repairs are left.
- **The end.** At the repair limit, at a reached Owner Cost Limit, with no picture, and with no report, nothing is stored. Billy gets the reason and the instruction to answer in another form and to say that the page did not work. Code checks the Owner Cost Limit before the first source and again before the look.
- **An Update has no look**, because it changes values and not the layout.

The Trust Level of a version is the lowest of its Turn and of the values that made it. `list` marks an untrusted name, and `read` marks the layout, the sources, and the values, so a later Turn that reads them becomes `untrusted`. A version and each value also keep the fact that untrusted File text is in them. Their text then has the File text mark, so the stricter rules for such text hold in the later Turn ([approvals and trust](approvals-and-trust.md)).

## Page Sources

A source is one member of the union in `page-source.ts`, with a `kind`, a `name` that the layout uses, and a `label` that the foot shows.

| Kind | Reads |
| --- | --- |
| `query` | One Routine through the query language of `routines`, with days that move ([below](#the-days-of-a-query)) |
| `script` | Frozen Snapshots through the Script runner, with no Intents and no `api.call`. The Snapshots include the Reminders to come ([code mode](code-mode.md#snapshot-sources)) |
| `service` | One frozen read of a connected service, and a Script that takes the values from `api.readResult` ([decision 0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md)) |
| `research` | Nothing at an open. It shows the result that a job wrote ([decision 0147](../decisions/0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md)) |

`readPageSource` is the one read for each kind, at the make and at each open. It answers `Read` (data, time, Trust Level, the File text fact, record ids) or `NotRead` (a problem in plain words for the page, a detail for Billy, and what it read). It checks the Owner Cost Limit first. `pageSourceServicesOf` gives both callers the same services. A new kind adds its schema and its read, and must give the ids of the records that it used, because Forget finds a value only by them. The schema has two forms: what Billy declares (`DeclaredLiveSourcesSchema` in the chat, `DeclaredSourcesSchema` in a job) and what a version keeps (the frozen form, with the Call Fingerprint). `read` gives Billy the declared form.

**One day for all sources** ([#1190](https://github.com/kacperborowieckb/billy/issues/1190), `page-days.ts`). A query, a Script, and a service read of a page use the same today, which starts at 04:00 as a day of a Routine does. So from 00:00 to 04:00 on a Monday each source shows the old week. Reason: an entry that the Owner logs in these hours belongs to the day before, and two weeks on one page do not fit together. `run_script` has [another start of the day](code-mode.md).

A Script gets `api.today` and `api.sunday`, the last day of the week of today, for "the Reminders until Sunday". A value that is only a day, such as an all-day event, shows no time: the format `time` gives nothing, and `datetime` gives only the day.

### More values for each group

A `query` with `groupBy` can have `also`: more values for each group, each with its own `key`, `aggregate`, and `field`. Code runs one query for each and puts the value under its key into the item of the group (`groups-with-more.ts`), so one table row or one place of a chart has all of them. An entry takes the Routine, the groups, the derived fields, and the drafts of the query, and also its `where`, `from`, and `to` when it does not give its own. An entry with a `field` and no `aggregate` gives this field of the one entry that gave the first value, such as the reps of the set with the best weight (`inPickedEntry`). It needs `max`, `min`, `best`, or `last` in the query, takes no `where`, `from`, or `to` of its own, and the earliest entry wins when two are equal. A group that one of them does not have shows "–" there. Code refuses `also` with no `groupBy`, and a key that is used two times or that is a field of each group already. Values of more than one Routine need a Script that returns one list. Reason: a table reads one list, and two sources gave two tables, so Billy could not add a second value to a table ([#1206](https://github.com/kacperborowieckb/billy/issues/1206)).

### The days of a query

`from`, `to`, and `compareTo` hold relative dates such as `{{week}}` and `{{week - 1 day}}` (`page-query.ts`). Code writes them for the [day of the page](#page-sources) at each open. A period that began and ends after that day ends on that day, because a streak and a rate of done days must not count the days to come. A typed day under a label such as "this week" shows an old number as a new one, so code refuses a typed day in a new source. Only when the Owner means exactly this day, the source gives the reason in `typedDaysBecause`. A typed end of the past then stays the same at each open. A page from before this rule keeps its typed days, but a period that runs ends today there too.

### A typed target in a query

A number that Billy types into an expression of `derived` stays old when its record changes, for example the target in `21.1 - km`. Code refuses such a number (`typed-targets.ts`), and Billy reads the target from its Note with a Script.

- A number that is added or subtracted is refused, except 0 and 1. The numbers of units (`100 - percent`, `24 - hours`) and the offsets of temperatures are refused only when a Note that matches `request` has the same number.
- A factor or a divisor is refused only when a Note that matches `request` has the same number, such as `km / 21.1`. The numbers of units, such as `/ 60` and `/ 1000`, and whole numbers below 10 are always permitted there, because a Note often has a small number for another thing.
- **Known limits.** Code does not find a target that is also a number of a unit (`km / 100`, or `100 - km` when no matching Note has the 100), a share of a target below 10, a share of a target that no matching Note has in the same form, or a target in `where`.

### A read of a connected service

- **Relative dates** (`relative-dates.ts`). A text argument can hold `{{today}}`, `{{week}}`, or `{{month}}`, with a shift (`{{week + 1 week}}`) and a form (`| date`, `| instant`, `| epoch`). Code writes them for the [day of the page](#page-sources) at the read, in the Owner's time zone, and a midnight has the offset of its own day. The version keeps the braces. An unknown date in braces is refused. A typed day in an argument is refused as in a query (`typed-argument-days.ts`), because a page of this week then stays in its first week. `typedDaysBecause` of the source permits it. Code finds a day in digits, also as an ISO time, with slashes, and as the seconds of a midnight. It does not find a day in words, such as `22 March`, milliseconds, or eight digits with no time. A page from before this rule keeps its typed days.
- **At the make** (`making-service-reads.ts`), code checks that the tool reads, freezes the Call Fingerprint (`freezeMcpRead`), and sends the read through the Call Runner as `call_mcp_tool`. So the gate, the Trust Level, and the own account rules are the rules of Billy's own read ([MCP Connections](mcp-connections.md)). When the read waits for the Owner, the page is not stored, and Billy gets the instruction to make the read itself first. A needed sign-in sends the Reconnect button.
- **At an open** (`open-service-read.ts`), `runFrozenRead` checks the state of the Connection, the arguments, the class `Read`, and the Call Fingerprint, and then calls the service. No gate, no model, and no message to the Owner. A call that was sent is one `McpToolCalled` Journal Entry with the `page-open:` Event id. It uses the account that is connected now.
- **A failure** gives its reason in plain words (`service-read-problem.ts`), and the other sources do not wait for it.
- **Trust.** The values are `untrusted` and have no record ids. The output of `read` and `list` names the Connections in `ownAccounts`, so a later Turn that reads the page closes the web and opens no write (`billy-pages-result-sources.ts`).

### A result of research

- **Only a job writes it** (`page-research.ts`). A job declares the kind `research` with `data`, next to any other source. A page has at most one. Billy gets the description of the kind only in a job, and the chat hands such a page over to a job.
- **The checks.** Each link in the data must be a Found URL of the job. A picture is `{picture: n}`, with the number of a picture that the job took. The data has the size limit of a Script result. A refusal names the link or the number.
- **What a value keeps.** The time of the write, the Trust Level of the job, the job id, the records and pictures that the job used, and the accounts of the Owner that it read. A later Turn that reads the page gets these accounts in `ownAccounts`.
- **Pictures.** The value names the File. Code puts the picture into the answer as data when the page opens or is drawn (`research-pictures.ts`), because a page has no network.
- **What the version keeps** (`FrozenResearch`): the request of the job, the names and types of the fields, and the trust facts of the job.

## Change a page

A change makes the next version, and its undo brings the version before it back ([decision 0150](../decisions/0150-a-change-of-a-billy-page-is-the-next-version-and-its-undo-brings-the-old-one-back.md)). The Owner asks for both in words.

- **The op `change`** (`change-page.ts`) takes the page id, `request`, and only what changes of the name, the locale, the layout, and the sources. Code keeps each other part. `sources` names every source of the next version. `{kind: "kept", name}` keeps one as it is.
- **Which page.** When the Owner asks for more on a subject that has a page, Billy changes that page. He makes a new one only when the Owner asks for a new one or the subject is another one. This is an instruction: no code checks the subject.
- **A change with no difference.** Code compares the name, the locale, the layout, and the sources with the stored version (`shows-same-page.ts`). A new source that the layout does not name is no difference. Such a change is refused before the gate, so it uses no repair and does not count toward the [change limit](approvals-and-trust.md#the-change-limit).
- **What code reads again.** A query and a Script are read again. A kept service source and a result of research keep their last value and its time, so a change makes no service call and starts no job.
- **`leaveOut`** takes items out of a result of research by their place, for example `flats.1`. Other sources refuse it, because their next read would bring the item back.
- **The check.** The new version goes through `checkedVersionOf`, so Billy looks at it before it is stored. A refusal leaves the page as it is, and tells Billy to use the repairs that are left before he answers, and not to say that a page cannot do it. Each other refused change counts toward the change limit of the run (3), as each change does.
- **The version number** is always new (`billy_pages.last_version`). A number is never used again after an undo, because the phone treats an equal number as equal content.
- **A change during a change.** When the page changed, was deleted, got the new result of an Update, or lost a value to a Forget while the new version was made, nothing is stored, and Billy reads the page again.
- **After the change**, code sends a new card. Each earlier card opens the newest version, because a card names only the page.
- **The op `delete`** marks the page (`deleted_at`). It leaves the list, and its cards open nothing. Its versions stay for the undo, and a Forget still reaches them. Its copies stay, because each is a dated File of the Owner.
- **A set of pages** goes in one `delete` call with `pageIds`, for example for "remove all of them, keep only the garden one" ([#1204](https://github.com/kacperborowieckb/billy/issues/1204)). `pageId` also works for one page. One undo brings back all of its pages that a Forget did not delete. Code checks each id before it deletes the first page, so one unknown id deletes nothing. The result has the number of deleted pages and of pages that stay, and Billy says both in one sentence. How it counts, and when it waits for one tap: [several records in one call](approvals-and-trust.md#several-records-in-one-call). A Background Job has no op `delete`.
- **The gate.** Both run with no tap (a set only with Owner words), also when the page has text of a stranger. After untrusted File text in the run they wait for the Owner, as each change does ([untrusted File text](approvals-and-trust.md#untrusted-file-text)). After the tap, a change of a Background Job sends its card with the result of the job. When the job already ended, no new card comes, and each earlier card opens the new version.
- **The undo** is `undo_receipt_item` ([what can be undone](receipts-and-undo.md#what-can-be-undone)). The undone version stays with the mark `undone_at`: nothing shows it, and it goes when no other version is left after a Forget.

### Ask Billy about this page

- **In the app**, the button below the page opens the chat. The page is the reply target of the next message, with its name in the bar above the Composer. The `SendText` frame has `page:<page id>` as `repliedToChannelMessageId` (`pageReplyTargetOf`), and the message shows the name of the page as its quote.
- **In Telegram**, the button below the page sends `POST /pages/ask`. Billy sends a message that names the page and opens the reply field (`force_reply`), and the page closes.
- **The context** (`page-asked-about.ts`). The Turn Context Block names the page when the message replies to the page, to its card, or to the question about it. With no reply, it names the page of the last message of Billy in that Channel, so "remove the second one" right after a card also works. An untrusted name is left out, and the id is there.
- The Owner can also name a page in the chat. Billy then finds it with `list`.

## Update

- A page with research has the state `update` in its last values (`pageUpdateStateOf`): `running`, or `ready` with a problem in plain words when the last Update brought no new result.
- `POST /pages/update` calls `updatePage`. It starts one job with the goal of the page. A tap while this job runs, also while it waits, answers `running` and starts nothing. At a reached Owner Cost Limit and with no free place for a job, it answers `ready` with the reason.
- The job is a normal [Background Job](background-jobs.md#a-job-that-updates-a-page). Its message ends with the card of the page.
- `billy_pages` with the op `update` gives the new result. It stays in the job (`stage-page-update.ts`) until the job is done. `applyPageUpdate` then writes the value, its date, and the new card picture to the page. The version number does not change.
- A job that fails, is stopped, or finds nothing leaves the old result and its date.
- **A change while the job runs.** The change does not wait, and the job does not stop. The new result goes to each version with the same research, also to the version that an undo brings back. When the Owner took items out, or undid that, while the job ran, the change of the Owner wins: the result is refused, and the page says to tap Update again. A job whose page was deleted is told that the page is gone. A result that the job gave before the delete shows only after an undo of the delete.
- The words of the Owner in each later change in the chat go to the next Update (`later-words.ts`), so the job knows, for example, which kind of item the Owner does not want. The newest `jobEarlierOwnerMessages` (10) stay.
- The control is outside the sandboxed page: a bar below the page in Telegram (`src/telegram/update-bar.ts` of the renderer) and a native button in the app.

## The card

- `sendPageCards` sends the Page cards after the reply of the Turn is confirmed. `card_event_id` of a page names the Event whose reply it follows. When the reply does not arrive, there is no card.
- **A waiting card needs a text** ([#1181](https://github.com/kacperborowieckb/billy/issues/1181), `page-message-waits.ts`). A Turn with a card or a [copy](#copies) to send cannot end with silence, with a reaction only, or with a hand-over to a Background Job. Billy gets a refusal and writes one sentence ([Refusals](conversation-and-turns.md#refusals)).
- Telegram shows the picture, the name, and the button "Open" (`web_app`). When the picture of the card is not kept, the card is a text message with the button.
- The app shows the picture, the name, and the button "Open". The item of the card in the Display transcript has the `pageId`, also for a card in Telegram. An app from before the page screen ignores it and shows the picture as a file.
- A job sends the card as the last item of its result message (`pageItemsOf`). When the job fails after it made a page, the card follows the failure message.
- When the Channel refuses the card, Billy says so in one line, and `send` sends the card again.
- `cardPictureOf` gives the newest file of the version with the purpose `card`. A better picture is one more `keepFile` with this purpose. The purpose `not_shown` is a card that is not the current one, for example the card of an Update that did not end.

## Open a page

The document and the answers are in [@repo/contracts](../../packages/contracts/src/billy-page.ts) (`billy-page`). The Edge routes are in `edge/billy-page-routes.ts` ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)):

| Route | Answer |
| --- | --- |
| `GET /pages/open?page=<id>` | The same document for each page, with no data |
| `POST /pages/last-values` | The layout and the last values with their times. It marks the page as opened. |
| `POST /pages/source` | The current value of one source, or its last value with the reason |
| `POST /pages/share` | A copy of what the page shows: sent to the Telegram chat, or its bytes for the app ([Copies](#copies)) |
| `POST /pages/update` | The state of the Update after the tap. A page with no research gets 404. |
| `POST /pages/ask` | Sends the question about the page to the Telegram chat, and says if it was sent. Only for Telegram, with its own limit for each network address. |
| `GET /pages/list` | The id, the name, and the last use of each page, the last used first. Only for the app. |

- `pageOwnerOf` finds the Owner from the `Authorization` header. In Telegram this is the signed login data of the Mini App. An old, changed, or missing proof, an account with no Owner, and a suspended Owner get 401. A page that this Owner does not have gets 404. In the app it is the Device authorization. A wrong secret, a revoked Device, and a suspended Owner get 401.
- The list takes only a Device proof, because the web has no list ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)). The last use of a page is its last open or its last change.
- `/pages/last-values`, `/pages/update`, and `/pages/list` have the limit of the Device socket for each network address. The list has its own key.
- A new open reads the sources again. In Telegram there is no pull to refresh.
- No model runs. A Script run at an open, also the Script of a service source, is a Usage row `script_run` with an Event id that starts with `page-open:`.
- A value is kept only when the page still has the version that was read and no Forget came between. `billy_pages.forget_count` counts each Forget for this.

## The app

The code is in `apps/mobile/src/pages`. One screen (`app/pages/[page].tsx`) shows each page, so a new page needs no app update.

- **Pages** in the ... menu opens the list. Its first entry is Progress, which keeps its native screen ([Routines](routines.md#the-progress-screen)). Then come the pages, the last used first. The search field finds pages by their names in the list that the phone has, so it also works offline. The list draws only the rows near the screen. A card in the chat opens the same screen.
- `openPage` shows the values that the phone keeps, then the last values of the server, then each current value when it arrives. Pull to refresh and the Refresh button read them again.
- When Billy does not answer, the page keeps its values and their times, and the foot says so. A page that is gone leaves the phone. A refused Device sees no values.
- The phone cache keeps the values of each opened page and the list ([Mobile Channel](mobile-channel.md#the-app-chat)). A Forget, a revoke, and an unpair remove them. An answer that the app asked for before a Forget is not kept, because each write names the transcript revision that the app had when it asked. A page that a new list does not have leaves the phone, and a page read or a list that started before that list does not bring it back. When two reads of one page overlap, the phone keeps the value of each source with the newest read time, and the version of the read that started last.
- A page from research has the Update button and the words of its state below the web view. The foot of the page shows the date. A new result has a later read time than the old one, so it replaces the old one on the phone. The phone does not keep the state of the Update, so offline there is no button and no old "looking again".
- `PageWebView` shows the live page in a web view (`react-native-webview`, in Expo Go). The web view permits only `about:blank` and `about:srcdoc`, keeps no data, and shows no link preview. The app opens a link in the browser only when the page asks for it and the link is in the values that the app has.

## Copies

A copy is a File with the values and the times of one moment, and it never changes ([decision 0148](../decisions/0148-a-file-is-a-dated-copy-of-a-billy-page.md)). There are two ways to ask for one, and `copyPage` (`copy-page.ts`) makes both:

- **Share** on the open page (`POST /pages/share`). The request has the version, and the read time and the problem of each source that the page shows, so the copy says the same. When the store has newer values, code makes no copy and says so. In Telegram the file comes into the chat as a document. In the app the answer has the bytes, and the share sheet opens. The route has its own limit for each network address.
- **Words in the chat** (the op `copy`). Code reads the sources again, as an open does (`copy-current-page.ts`). `sendPageCopies` sends the file after the reply is confirmed, also in the app. When only a file is asked for, Billy makes the page first, so its card comes too.

| Form | Made with | File |
| --- | --- | --- |
| `pdf` | The Browser Run action `pdf` on A4 | Page breaks between parts, and the table header on each paper page |
| `picture` | The action `screenshot` | One PNG of the full page at phone width |
| `csv` | The action `content`, which gives the tables of the drawn page | The tables, then each source with its time and its problem (`page-csv.ts`) |

- A copy of a page from research shows the date of the result, because no read replaces it. A job makes no copy: it makes the page, and the Owner shares it from there.
- A page with no table gives no CSV. At the reached Owner Cost Limit there is no copy. The reason goes to the Owner in one line.
- A copy is light, shows the full date at its foot, and has no controls. Only links of the data work in a PDF.
- The File has the origin `billy_page`, the Trust Level of the page and its values, and the name `<page> <day>`. `files` op `find` offers it.
- The browser time is a Usage row with the task `page_picture`. No model runs.

## Versions and files

- `billy_pages` holds the page and the number of its current version. `billy_page_versions` holds the name, the locale, the layout, and the sources of each version. `billy_page_values` holds the last value of each source of each version.
- A change writes a new version and sets the current number. An undo sets the number back and marks the undone version (`undone_at`). `last_version` is the highest number that was ever used.
- `billy_page_files` links a File to a version with a purpose and the ids of the records in it. The purposes are `card`, `not_shown`, `copy`, and `unfinished`. Only a File with the purpose `copy` shows in `files` op `find`. An Update changes only which card is the current one, and no copy.
- `keepFile` (`page-files.ts`) writes the row and its link with the purpose `unfinished`, then the bytes, then the real purpose. When the write fails, it deletes the object, the link, and the row. A Forget during the write finds the link, and then the copy is not sent.

## Forget

- A version goes when the Turn that made it is in the plan, or when its name, layout, or sources name a forgotten id. The Turns that name such a page join the plan, except the Turns that made its earlier versions, because those cannot hold what a later version said.
- A version also goes when the job that made it is forgotten, or when its request holds a forgotten message, also one that steered the job.
- A last value and a file go when their version goes, or when their `record_ids` hold a forgotten id. For a result of research, these include the messages of the request and the messages that steered its job. The next open reads the value again from what is left. A result of research does not come back, and Update can bring a new one.
- A page with no version left goes, and its card opens nothing. Else the newest version that is left and not undone is the current one.
- A Turn or a job that read the text of a copy is found through `file_text_reads`, so its reply and its result go with the copy. A value of another page that read the copy goes too, with the copies of that value.
- Each Forget raises the transcript revision, so each phone drops its copies of pages and of the list at its next connect.
- The question of "Ask Billy about this page" has the page id in the Display transcript, so it goes when a version of its page goes.
- The preview names the pages that go and the pages that only lose saved values ([Storage and Forget](storage-and-forget.md)).

## The renderer

- One renderer draws a page from its layout and its named values. The same page body is the live page and the source of each copy.
- The layout is HTML, CSS, and SVG. It refers to values by name, and it can use the kit. The markup and the kit are in the [renderer guide](../../packages/billy-page/README.md).
- A value is always text and never markup. Numbers, days, and times follow the locale and the time zone of the Owner.
- A name that no source has, a wrong type, an unknown part, and a part with no name for a screen reader are problems that the renderer reports.
- **A comparison** of 2 to 4 things has its own part, `billy-comparison`. The things stand next to each other at phone width. When a word does not fit, for example with large text, the things stand below each fact.
- **Short dates on an axis** ([#1200](https://github.com/kacperborowieckb/billy/issues/1200)). Code writes a day, a week, or a month in the names of a chart short and in the locale of the Owner, such as "30 Nov". No name leaves the page, and each bar of a chart with long names has its name.
- **No heading two times.** Code hides the label of a part, and the first text below a heading, when it only repeats the heading above it.
- The foot of the page names each source with its time and its problem. Code draws it, not the layout.

## Safety

- A page has no network, and its layout runs no script and has no frame of its own.
- A live page runs in a sandboxed frame. It cannot read or navigate the document around it.
- A page asks to open a link only when the Owner taps it and the link is in the data. The code around the page checks this again.
- Sort, filter, and tabs change only what the page shows, and store nothing.

## Proof

The bench draws a page to a picture and lists its requests with no deploy ([renderer guide](../verification/billy-page.md)). `pnpm control request --open-page` makes and opens a page on a local Worker, `pnpm control device chat --open-page` opens it as the app does, `--share` with either command shares it in each form, `--say-about-page` changes, undoes, or deletes it in words, and `pnpm control mcp-flow --part week-page` makes and opens a page of the week with the fake calendar ([agent guide](../verification/agent.md#billy-pages)). The Eval Cases `page-*` measure the pages, the form, and the offer with the real model ([Eval](../verification/agent.md#eval)).

## Why

- [0140](../decisions/0140-billy-pages-have-a-free-layout-with-a-kit.md): a free layout with a kit, and one renderer for each place.
- [0141](../decisions/0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md): no network, links only from the data, and no script of the layout.
- [0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md): values only from sources, and a strict number check.
- [0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md): single live pages on the web, and the proof of the Owner at each request.
- [0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md): frozen service reads with relative dates, and Reminders.
- [0147](../decisions/0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md): a result that a job wrote, with a date of code, and Update as a job with the same goal.
- [0148](../decisions/0148-a-file-is-a-dated-copy-of-a-billy-page.md): a file is a dated copy of a page and never changes.
- [0150](../decisions/0150-a-change-of-a-billy-page-is-the-next-version-and-its-undo-brings-the-old-one-back.md): a change makes the next version, and its undo brings the old one back.
