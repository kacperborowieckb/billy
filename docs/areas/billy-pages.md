# Billy Pages

The rules that are true now for Billy Pages: pages that Billy makes for the Owner, with current values. The full design is spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). Terms follow [CONTEXT.md](../../CONTEXT.md).

Built: the page renderer, the first kit, and the bench ([#1164](https://github.com/kacperborowieckb/billy/issues/1164)); a page of the Owner's records that opens live in Telegram ([#1165](https://github.com/kacperborowieckb/billy/issues/1165)); the page screen and the Pages list in the app ([#1167](https://github.com/kacperborowieckb/billy/issues/1167)); sources from connected services and Reminders ([#1168](https://github.com/kacperborowieckb/billy/issues/1168)); a page from the research of a job, with its date and Update ([#1169](https://github.com/kacperborowieckb/billy/issues/1169)); Billy's look at the picture ([#1166](https://github.com/kacperborowieckb/billy/issues/1166)); dated copies as a PDF, a picture, or a CSV ([#1170](https://github.com/kacperborowieckb/billy/issues/1170)). Not built: changes, undo, and delete ([#1171](https://github.com/kacperborowieckb/billy/issues/1171)).

## Make a page

The code is in `apps/agent/src/billy-page`. The tool `billy_pages` has the ops `make`, `list`, `read`, and `send`, in the chat also `copy`, and in a job also `update`. It is in each chat run and in each job of the Owner, in the ability group "Pages", with the call class `Read`: a page only shows records, changes none, and reaches nobody but the Owner. A page that is there has no undo and no delete until [#1171](https://github.com/kacperborowieckb/billy/issues/1171), which gives the ops that change a page their own call class.

`checkedVersionOf` in `make-page.ts` does steps 1 to 4 in order. It is the one way to a new version, so a new op that writes a version calls it too. A refusal gives Billy the reason, stores nothing, and sends no card:

1. **The number check** (`typed-numbers.ts`). A digit that a person can see in the layout or in a label is refused ([decision 0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md)). Digits directly after a letter are part of a name.
2. **The freeze and the read of each source.** Code freezes each service read, then reads each source. Each one must answer. A page has at most as many sources with a Script as a Turn has Script runs (`maxScriptRunsPerTurn`).
3. **The picture.** Browser Run draws the page body at phone size. The problems that the renderer reports refuse the page. The refusal can quote a value, so it has the Trust Level of the values, and the Turn is linked to their records. The browser time is a Usage row with the task `page_picture`.
4. **The look** ([below](#the-look)).
5. **The store.** The page, its first version, and its first values are written in one transaction. Then the picture is kept.

### The look

Billy sees each new version before it is stored ([decision 0149](../decisions/0149-billy-looks-at-each-page-before-he-stores-it.md)).

- **The pictures** (`look-before-storing.ts`). The first picture is the first phone screen, which is also the picture of the card. The renderer tells the height of the page, and code draws each other screen, at most `maxPagePhoneScreens` (8). A longer page gives its first screens and its last one, and the look is told so.
- **The call** (`look-at-page.ts`, `page-look-prompt.ts`). One model step with the Model Task `page_look` gets the pictures, the name, and `request`, the field of `make` with what the Owner wants to see. It answers with `report_look` and a list of problems: broken, unreadable, wrong for the request, or generic.
- **A repair.** A problem refuses the page. Billy gets the text of the problems, with the Trust Level of the values, and makes the page again. `maxPageRepairsPerRun` (2) limits the repairs of one chat Turn or of one whole job. `refused-looks.ts` counts them from Usage and the stored versions.
- **The end.** At the repair limit, at a reached Owner Cost Limit, with no picture, and with no report, nothing is stored. Billy gets the reason and the instruction to answer in another form and to say that the page did not work. Code checks the Owner Cost Limit before the first source and again before the look.
- **An Update has no look**, because it changes values and not the layout.

The Trust Level of a version is the lowest of its Turn and of the values that made it. `list` marks an untrusted name, and `read` marks the layout, the sources, and the values, so a later Turn that reads them becomes `untrusted`. A version and each value also keep the fact that untrusted File text is in them. Their text then has the File text mark, so the stricter rules for such text hold in the later Turn ([approvals and trust](approvals-and-trust.md)).

## Page Sources

A source is one member of the union in `page-source.ts`, with a `kind`, a `name` that the layout uses, and a `label` that the foot shows.

| Kind | Reads |
| --- | --- |
| `query` | One Routine through the query language of `routines` |
| `script` | Frozen Snapshots through the Script runner, with no Intents and no `api.call`. The Snapshots include the Reminders to come ([code mode](code-mode.md#snapshot-sources)) |
| `service` | One frozen read of a connected service, and a Script that takes the values from `api.readResult` ([decision 0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md)) |
| `research` | Nothing at an open. It shows the result that a job wrote ([decision 0147](../decisions/0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md)) |

`readPageSource` is the one read for each kind, at the make and at each open. It answers `Read` (data, time, Trust Level, the File text fact, record ids) or `NotRead` (a problem in plain words for the page, a detail for Billy, and what it read). It checks the Owner Cost Limit first. `pageSourceServicesOf` gives both callers the same services. A new kind adds its schema and its read, and must give the ids of the records that it used, because Forget finds a value only by them. The schema has two forms: what Billy declares (`DeclaredLiveSourcesSchema` in the chat, `DeclaredSourcesSchema` in a job) and what a version keeps (the frozen form, with the Call Fingerprint). `read` gives Billy the declared form.

### A read of a connected service

- **Relative dates** (`relative-dates.ts`). A text argument can hold `{{today}}`, `{{week}}`, or `{{month}}`, with a shift (`{{week + 1 week}}`) and a form (`| date`, `| instant`, `| epoch`). Code writes them for the day of the read in the Owner's time zone, and a midnight has the offset of its own day. The version keeps the braces. An unknown date in braces is refused.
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

## Update

- A page with research has the state `update` in its last values (`pageUpdateStateOf`): `running`, or `ready` with a problem in plain words when the last Update brought no new result.
- `POST /pages/update` calls `updatePage`. It starts one job with the goal of the page. A tap while this job runs, also while it waits, answers `running` and starts nothing. At a reached Owner Cost Limit and with no free place for a job, it answers `ready` with the reason.
- The job is a normal [Background Job](background-jobs.md#a-job-that-updates-a-page). Its message ends with the card of the page.
- `billy_pages` with the op `update` gives the new result. It stays in the job (`stage-page-update.ts`) until the job is done. `applyPageUpdate` then writes the value, its date, and the new card picture to the page. The version number does not change.
- A job that fails, is stopped, or finds nothing leaves the old result and its date.
- The control is outside the sandboxed page: a bar below the page in Telegram (`src/telegram/update-bar.ts` of the renderer) and a native button in the app.

## The card

- `sendPageCards` sends the Page cards after the reply of the Turn is confirmed. `card_event_id` of a page names the Event whose reply it follows. When the reply does not arrive, there is no card.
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
| `GET /pages/list` | The id, the name, and the last use of each page, the last used first. Only for the app. |

- `pageOwnerOf` finds the Owner from the `Authorization` header. In Telegram this is the signed login data of the Mini App. An old, changed, or missing proof, an account with no Owner, and a suspended Owner get 401. A page that this Owner does not have gets 404. In the app it is the Device authorization. A wrong secret, a revoked Device, and a suspended Owner get 401.
- The list takes only a Device proof, because the web has no list ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)). The last use of a page is its last open or its last change.
- `/pages/last-values`, `/pages/update`, and `/pages/list` have the limit of the Device socket for each network address. The list has its own key.
- A new open reads the sources again. In Telegram there is no pull to refresh.
- No model runs. A Script run at an open, also the Script of a service source, is a Usage row `script_run` with an Event id that starts with `page-open:`.
- A value is kept only when the page still has the version that was read and no Forget came between. `billy_pages.forget_count` counts each Forget for this.

## The app

The code is in `apps/mobile/src/pages`. One screen (`app/pages/[page].tsx`) shows each page, so a new page needs no app update.

- **Pages** in the ... menu opens the list. Its first entry is Progress, which keeps its native screen ([Routines](routines.md#the-progress-screen)). Then come the pages, the last used first. A card in the chat opens the same screen.
- `openPage` shows the values that the phone keeps, then the last values of the server, then each current value when it arrives. Pull to refresh and the Refresh button read them again.
- When Billy does not answer, the page keeps its values and their times, and the foot says so. A page that is gone leaves the phone. A refused Device sees no values.
- The phone cache keeps the values of each opened page and the list ([Mobile Channel](mobile-channel.md#the-app-chat)). A Forget, a revoke, and an unpair remove them. An answer that the app asked for before a Forget is not kept, because each write names the transcript revision that the app had when it asked. When two reads of one page overlap, the phone keeps the value of each source with the newest read time, and the version of the read that started last.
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
- The File has the origin `billy_page`, the Trust Level of the page and its values, and the name `<page> <day>`. `find_files` offers it.
- The browser time is a Usage row with the task `page_picture`. No model runs.

## Versions and files

- `billy_pages` holds the page and the number of its current version. `billy_page_versions` holds the name, the locale, the layout, and the sources of each version. `billy_page_values` holds the last value of each source of each version.
- A change writes a new version and sets the current number. An undo sets the number back. No code edits a version.
- `billy_page_files` links a File to a version with a purpose and the ids of the records in it. The purposes are `card`, `not_shown`, `copy`, and `unfinished`. Only a File with the purpose `copy` shows in `find_files`. An Update changes only which card is the current one, and no copy.
- `keepFile` (`page-files.ts`) writes the row and its link with the purpose `unfinished`, then the bytes, then the real purpose. When the write fails, it deletes the object, the link, and the row. A Forget during the write finds the link, and then the copy is not sent.

## Forget

- A version goes when the Turn that made it is in the plan, or when its name, layout, or sources name a forgotten id. The Turns that name such a page join the plan, except the Turns that made its earlier versions, because those cannot hold what a later version said.
- A version also goes when the job that made it is forgotten, or when its request holds a forgotten message, also one that steered the job.
- A last value and a file go when their version goes, or when their `record_ids` hold a forgotten id. For a result of research, these include the messages of the request and the messages that steered its job. The next open reads the value again from what is left. A result of research does not come back, and Update can bring a new one.
- A page with no version left goes, and its card opens nothing. Else the newest version that is left is the current one.
- A Turn or a job that read the text of a copy is found through `file_text_reads`, so its reply and its result go with the copy. A value of another page that read the copy goes too, with the copies of that value.
- Each Forget raises the transcript revision, so each phone drops its copies of pages and of the list at its next connect.
- The preview names the pages that go and the pages that only lose saved values ([Storage and Forget](storage-and-forget.md)).

## The renderer

- One renderer draws a page from its layout and its named values. The same page body is the live page and the source of each copy.
- The layout is HTML, CSS, and SVG. It refers to values by name, and it can use the kit. The markup and the kit are in the [renderer guide](../../packages/billy-page/README.md).
- A value is always text and never markup. Numbers, days, and times follow the locale and the time zone of the Owner.
- A name that no source has, a wrong type, an unknown part, and a part with no name for a screen reader are problems that the renderer reports.
- The foot of the page names each source with its time and its problem. Code draws it, not the layout.

## Safety

- A page has no network, and its layout runs no script and has no frame of its own.
- A live page runs in a sandboxed frame. It cannot read or navigate the document around it.
- A page asks to open a link only when the Owner taps it and the link is in the data. The code around the page checks this again.
- Sort, filter, and tabs change only what the page shows, and store nothing.

## Proof

The bench draws a page to a picture and lists its requests with no deploy ([renderer guide](../verification/billy-page.md)). `pnpm control request --open-page` makes and opens a page on a local Worker, `pnpm control device chat --open-page` opens it as the app does, `--share` with either command shares it in each form, and `pnpm control mcp-flow --part week-page` makes and opens a page of the week with the fake calendar ([agent guide](../verification/agent.md#billy-pages)).

## Why

- [0140](../decisions/0140-billy-pages-have-a-free-layout-with-a-kit.md): a free layout with a kit, and one renderer for each place.
- [0141](../decisions/0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md): no network, links only from the data, and no script of the layout.
- [0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md): values only from sources, and a strict number check.
- [0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md): single live pages on the web, and the proof of the Owner at each request.
- [0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md): frozen service reads with relative dates, and Reminders.
- [0147](../decisions/0147-a-page-from-research-keeps-its-result-and-update-is-a-job-with-the-same-goal.md): a result that a job wrote, with a date of code, and Update as a job with the same goal.
- [0148](../decisions/0148-a-file-is-a-dated-copy-of-a-billy-page.md): a file is a dated copy of a page and never changes.
