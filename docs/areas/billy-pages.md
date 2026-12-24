# Billy Pages

The rules that are true now for Billy Pages: pages that Billy makes for the Owner, with current values. The full design is spec [#1160](https://github.com/kacperborowieckb/billy/issues/1160). Terms follow [CONTEXT.md](../../CONTEXT.md).

Built: the page renderer, the first kit, and the bench ([#1164](https://github.com/kacperborowieckb/billy/issues/1164)); a page of the Owner's records that opens live in Telegram ([#1165](https://github.com/kacperborowieckb/billy/issues/1165)); the page screen and the Pages list in the app ([#1167](https://github.com/kacperborowieckb/billy/issues/1167)); sources from connected services and Reminders ([#1168](https://github.com/kacperborowieckb/billy/issues/1168)). Not built: Billy's look at the picture ([#1166](https://github.com/kacperborowieckb/billy/issues/1166)), research ([#1169](https://github.com/kacperborowieckb/billy/issues/1169)), copies ([#1170](https://github.com/kacperborowieckb/billy/issues/1170)), and changes, undo, and delete ([#1171](https://github.com/kacperborowieckb/billy/issues/1171)).

## Make a page

The code is in `apps/agent/src/billy-page`. The tool `billy_pages` has the ops `make`, `list`, `read`, and `send`. It is in each chat run, in the ability group "Pages", with the call class `Read`: a page only shows records, changes none, and reaches nobody but the Owner. A page that is there has no undo and no delete until [#1171](https://github.com/kacperborowieckb/billy/issues/1171), which gives the ops that change a page their own call class.

`make-page.ts` does these steps in order. A refusal gives Billy the reason, stores nothing, and sends no card:

1. **The number check** (`typed-numbers.ts`). A digit that a person can see in the layout or in a label is refused ([decision 0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md)). Digits directly after a letter are part of a name.
2. **The freeze and the read of each source.** Code freezes each service read, then reads each source. Each one must answer. A page has at most as many sources with a Script as a Turn has Script runs (`maxScriptRunsPerTurn`).
3. **The picture.** Browser Run draws the page body at phone size. The problems that the renderer reports refuse the page. The refusal can quote a value, so it has the Trust Level of the values, and the Turn is linked to their records. When no picture comes, the page is stored with an unchecked layout, and its card has no picture. The browser time is a Usage row with the task `page_picture`.
4. **The store.** The page, its first version, and its first values are written in one transaction. Then the picture is kept.

The Trust Level of a version is the lowest of its Turn and of the values that made it. `list` marks an untrusted name, and `read` marks the layout, the sources, and the values, so a later Turn that reads them becomes `untrusted`. A version and each value also keep the fact that untrusted File text is in them. Their text then has the File text mark, so the stricter rules for such text hold in the later Turn ([approvals and trust](approvals-and-trust.md)).

## Page Sources

A source is one member of the union in `page-source.ts`, with a `kind`, a `name` that the layout uses, and a `label` that the foot shows.

| Kind | Reads |
| --- | --- |
| `query` | One Routine through the query language of `routines` |
| `script` | Frozen Snapshots through the Script runner, with no Intents and no `api.call`. The Snapshots include the Reminders to come ([code mode](code-mode.md#snapshot-sources)) |
| `service` | One frozen read of a connected service, and a Script that takes the values from `api.readResult` ([decision 0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md)) |

`readPageSource` is the one read for each kind, at the make and at each open. It answers `Read` (data, time, Trust Level, the File text fact, record ids) or `NotRead` (a problem in plain words for the page, a detail for Billy, and what it read). It checks the Owner Cost Limit first. `pageSourceServicesOf` gives both callers the same services. A new kind adds its schema and its read, and must give the ids of the records that it used, because Forget finds a value only by them. The schema has two forms: what Billy declares (`DeclaredSourcesSchema`) and what a version keeps (the frozen form, with the Call Fingerprint). `read` gives Billy the declared form.

### A read of a connected service

- **Relative dates** (`relative-dates.ts`). A text argument can hold `{{today}}`, `{{week}}`, or `{{month}}`, with a shift (`{{week + 1 week}}`) and a form (`| date`, `| instant`, `| epoch`). Code writes them for the day of the read in the Owner's time zone, and a midnight has the offset of its own day. The version keeps the braces. An unknown date in braces is refused.
- **At the make** (`making-service-reads.ts`), code checks that the tool reads, freezes the Call Fingerprint (`freezeMcpRead`), and sends the read through the Call Runner as `call_mcp_tool`. So the gate, the Trust Level, and the own account rules are the rules of Billy's own read ([MCP Connections](mcp-connections.md)). When the read waits for the Owner, the page is not stored, and Billy gets the instruction to make the read itself first. A needed sign-in sends the Reconnect button.
- **At an open** (`open-service-read.ts`), `runFrozenRead` checks the state of the Connection, the arguments, the class `Read`, and the Call Fingerprint, and then calls the service. No gate, no model, and no message to the Owner. A call that was sent is one `McpToolCalled` Journal Entry with the `page-open:` Event id. It uses the account that is connected now.
- **A failure** gives its reason in plain words (`service-read-problem.ts`), and the other sources do not wait for it.
- **Trust.** The values are `untrusted` and have no record ids. The output of `read` and `list` names the Connections in `ownAccounts`, so a later Turn that reads the page closes the web and opens no write (`billy-pages-result-sources.ts`).

## The card

- `sendPageCards` sends the Page cards after the reply of the Turn is confirmed. `card_event_id` of a page names the Event whose reply it follows. When the reply does not arrive, there is no card.
- Telegram shows the picture, the name, and the button "Open" (`web_app`). With no picture, the card is a text message with the button.
- The app shows the picture, the name, and the button "Open". The item of the card in the Display transcript has the `pageId`, also for a card in Telegram. An app from before the page screen ignores it and shows the picture as a file.
- When the Channel refuses the card, Billy says so in one line, and `send` sends the card again.
- `cardPictureOf` gives the newest file of the version with the purpose `card`. A better picture is one more `keepCardPicture`.

## Open a page

The document and the answers are in [@repo/contracts](../../packages/contracts/src/billy-page.ts) (`billy-page`). The Edge routes are in `edge/billy-page-routes.ts` ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)):

| Route | Answer |
| --- | --- |
| `GET /pages/open?page=<id>` | The same document for each page, with no data |
| `POST /pages/last-values` | The layout and the last values with their times. It marks the page as opened. |
| `POST /pages/source` | The current value of one source, or its last value with the reason |
| `GET /pages/list` | The id, the name, and the last use of each page, the last used first. Only for the app. |

- `pageOwnerOf` finds the Owner from the `Authorization` header. In Telegram this is the signed login data of the Mini App. An old, changed, or missing proof, an account with no Owner, and a suspended Owner get 401. A page that this Owner does not have gets 404. In the app it is the Device authorization. A wrong secret, a revoked Device, and a suspended Owner get 401.
- The list takes only a Device proof, because the web has no list ([decision 0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md)). The last use of a page is its last open or its last change.
- `/pages/last-values` and `/pages/list` have the limit of the Device socket for each network address, each under its own key.
- A new open reads the sources again. In Telegram there is no pull to refresh.
- No model runs. A Script run at an open, also the Script of a service source, is a Usage row `script_run` with an Event id that starts with `page-open:`.
- A value is kept only when the page still has the version that was read and no Forget came between. `billy_pages.forget_count` counts each Forget for this.

## The app

The code is in `apps/mobile/src/pages`. One screen (`app/pages/[page].tsx`) shows each page, so a new page needs no app update.

- **Pages** in the ... menu opens the list. Its first entry is Progress, which keeps its native screen ([Routines](routines.md#the-progress-screen)). Then come the pages, the last used first. A card in the chat opens the same screen.
- `openPage` shows the values that the phone keeps, then the last values of the server, then each current value when it arrives. Pull to refresh and the Refresh button read them again.
- When Billy does not answer, the page keeps its values and their times, and the foot says so. A page that is gone leaves the phone. A refused Device sees no values.
- The phone cache keeps the values of each opened page and the list ([Mobile Channel](mobile-channel.md#the-app-chat)). A Forget, a revoke, and an unpair remove them. An answer that the app asked for before a Forget is not kept, because each write names the transcript revision that the app had when it asked. When two reads of one page overlap, the phone keeps the value of each source with the newest read time, and the version of the read that started last.
- `PageWebView` shows the live page in a web view (`react-native-webview`, in Expo Go). The web view permits only `about:blank` and `about:srcdoc`, keeps no data, and shows no link preview. The app opens a link in the browser only when the page asks for it and the link is in the values that the app has.

## Versions and files

- `billy_pages` holds the page and the number of its current version. `billy_page_versions` holds the name, the locale, the layout, and the sources of each version. `billy_page_values` holds the last value of each source of each version.
- A change writes a new version and sets the current number. An undo sets the number back. No code edits a version.
- `billy_page_files` links a File to a version with a purpose and the ids of the records in it. A copy is one more purpose. A File with the purpose `card` does not show in `find_files`.

## Forget

- A version goes when the Turn that made it is in the plan, or when its name, layout, or sources name a forgotten id. The Turns that name such a page join the plan, except the Turns that made its earlier versions, because those cannot hold what a later version said.
- A last value and a file go when their version goes, or when their `record_ids` hold a forgotten id. The next open reads the value again from what is left.
- A page with no version left goes, and its card opens nothing. Else the newest version that is left is the current one.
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

The bench draws a page to a picture and lists its requests with no deploy ([renderer guide](../verification/billy-page.md)). `pnpm control request --open-page` makes and opens a page on a local Worker, `pnpm control device chat --open-page` opens it as the app does, and `pnpm control mcp-flow --part week-page` makes and opens a page of the week with the fake calendar ([agent guide](../verification/agent.md#billy-pages)).

## Why

- [0140](../decisions/0140-billy-pages-have-a-free-layout-with-a-kit.md): a free layout with a kit, and one renderer for each place.
- [0141](../decisions/0141-a-billy-page-has-no-network-and-runs-no-script-of-billy.md): no network, links only from the data, and no script of the layout.
- [0142](../decisions/0142-the-values-of-a-billy-page-come-only-from-its-sources.md): values only from sources, and a strict number check.
- [0143](../decisions/0143-a-billy-page-opens-as-a-single-live-page-on-the-web.md): single live pages on the web, and the proof of the Owner at each request.
- [0144](../decisions/0144-a-billy-page-reads-a-connected-service-with-a-frozen-read-that-moves-with-the-day.md): frozen service reads with relative dates, and Reminders.
