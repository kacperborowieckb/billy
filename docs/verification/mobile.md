# Mobile verification

Run `pnpm --filter @repo/mobile verify`. It runs `tsc` (types), `map --check` (the [Feature Map](mobile-feature-map.md), built from the route list that Expo Router makes for iOS from `apps/mobile/app`, must be up to date; run `pnpm --filter @repo/mobile map` after a route change), `expo export --platform ios` (Metro must bundle the app, with the tokens and the mascot portrait), and the tests in `apps/mobile/test`. The tests check:

- No color is written by hand in `apps/mobile/app` or `apps/mobile/src`: colors come from `@repo/tokens`.
- The Expo config names the app "Billy" and its icon file exists.
- The app has a root layout and a home screen.
- `test/transcript-state.test.mjs` checks the chat state of the live chat:
  - The first sync reads the newest page, and later syncs read after the newest item.
  - An older page that reaches the start ends older reads.
  - A page after the newest item that has more asks for the next one.
  - An item that arrives twice shows once.
  - A sent text shows faded until its stored item arrives.
  - Both Channels show in order, and a reaction item adds no message.
  - A time separator starts the chat and each gap of 30 minutes, with today, yesterday, or the date.
  - An older read that a closed socket never answered is free again after the next connect.
  - Typing ends only for an app text from Billy after the cursor of the `Typing` frame.
  - A sync wanted while one runs waits and runs once after it.
  - An Owner proof link item of either Channel shows as a Billy message with a button that opens its edge path.
  - A reaction of Billy shows on the message of its Channel that it reacts to, and a reaction on a message that is not loaded shows nothing.
  - A reply shows the quoted message, or "Earlier message" when the quote is unknown.
  - A document shows as a file item with its item id.
  - The Owner can reply only to a message of the app, the `SendText` frame names the replied-to id, and the faded sent text shows the quote.
- `test/approval-state.test.mjs` checks the approval cards: the buttons of an Approval, a Batch, a Server Question, and a Proposal match Telegram, with Details where Telegram shows it; an Approval with its own answer labels (a Routine card) shows [Start] [Details] [No]; the card header, and no header for a card whose Approvals all have their own labels; the newest `ApprovalsEdited` item replaces the Approvals of its message and shows no row; a press disables the buttons until its status arrives, is sent again until `PressStored`, and shows the notice of `PressAnswered`; each button of an Approval has its own key, also when two Choices share a label.
- `test/source.test.mjs` checks that an opened document is one temporary file in the cache folder, deleted by the next open and when the chat starts, and that the app and `packages/contracts` use no `toSorted`, `toReversed`, or `toSpliced`, which Hermes in Expo Go lacks.
- `test/pending-file.test.mjs` checks that a waiting file is uploaded and never sent as a text frame, that its metadata has whole seconds and no empty caption, and that the stored item replaces it and its local copy is dropped. `test/phone-cache.test.mjs` checks that a waiting file survives a restart and that a clear removes it.
- `test/phone-cache.test.mjs` runs the phone cache on `node:sqlite`:
  - A reopened app syncs after its stored cursor. It sends its outbox again with the same client message id.
  - A text with `TextStored` is not sent again after a restart.
  - Items older than 90 days are dropped. A scroll up then reads before the oldest kept item.
  - An older page that a scroll up read is not kept when it is older than 90 days.
  - The start of the transcript stays known while its first item is in the cache.
  - An Owner with only the app sees no Telegram line at the start, also offline after a restart.
  - An outbox text keeps its reply target after a restart, and its `SendText` names the replied-to id.
  - An Approval message and its edit, with every field of the Approvals, come back from the cache after a restart.
  - A cache of another Device is cleared. A cache that cannot open leaves the chat in memory.
  - The end of a pairing (revoke, unpair, Forget) deletes every row of the cache, and a write that the old cache queued before the clear keeps nothing.
- `test/open-page.test.mjs` opens pages with the phone cache on `node:sqlite` and a Billy that answers, does not answer, or refuses:
  - The last values show at once, then the current ones. A refresh reads them again.
  - An opened page opens offline after a restart with its last values and their times. The list does the same.
  - A search in a list of 200 pages gives only the pages with its words, also offline.
  - A source that is not read keeps its last value and says so.
  - Two overlapping reads of one page keep the value with the newest read time, and a slow read brings back no other version and no page that is gone.
  - A page that is gone or is not in a new list leaves the phone, and a slow page read or a slow older list does not bring it back. A refused Device sees no values.
  - A new transcript revision (a Forget), an unpair, and another Device remove the pages and the list. An answer from before the Forget is not kept.
  - A new result of the same page version replaces the old one with its date. The phone does not say offline that Billy still looks again. A tap on Update shows the state that Billy answers, or that the Update did not start.
  - Share asks for a copy of the version, the read times, and the problems that the page shows, and says why there is no copy. The share sheet has no automatic check.
- `test/transcript-state.test.mjs` checks that a page card shows its name and its picture, and names its page. `test/source.test.mjs` checks the settings of the web view: it loads only the page itself and keeps nothing on the phone.
- `test/live-view.test.mjs` renders the screen of the [live view](../areas/mobile-channel.md#the-live-view) with `react-test-renderer` and a Billy that answers, refuses, or does not answer:
  - Each new picture shows with its line, with the Device authorization on each request.
  - The zoom goes past the full size of the page, and a new picture keeps the same zoom area.
  - A view that opens before the browser becomes live by itself, and ends in words with no picture.
  - Stop says what happened, also when the send of a form already started or when Billy did not answer.
  - A 401 takes the picture away, and the end of the pairing closes the view.
  - After a lost connection, and while the app is not active, the picture is faded and the view does not say "Live".
  - The names and roles for VoiceOver, and no picture in the phone cache.
  - Show me opens the view, and the button of an earlier message still sends a press.

  `test/load-screens.mjs` lets Node load the screens, and `test/phone-parts.mjs` stands for the parts of iOS. They do not prove the look, the gesture, or VoiceOver on an iPhone.

- `test/read-marker.test.mjs` checks the unread line and the banner:
  - A Proactive Message that came while the app was closed shows under the unread line, above its time separator.
  - An opening with nothing new shows no line, also for a later message.
  - The Owner's own app texts and Billy's reactions are not unread. An Owner text from Telegram is unread. An edit of an Approval message is not unread, and a new Approval message is.
  - A text from the Owner removes the line. The read cursor only moves forward.
  - The banner names only new texts from Billy after the newest item. The first page and older pages show no banner.
- The pairing store reads, writes, and deletes the Keychain item with the access `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, the pairing state saves through it, the end of a pairing deletes the Keychain item, the phone cache, and the opened document, and no other source file uses a store (`expo-secure-store`, AsyncStorage, `localStorage`, `expo-sqlite`, `expo-file-system`), except `open-document` for the one opened document file, `attachment-store` for the files that wait for their upload (deleted at the end of a pairing), and `src/chat/phone-cache-database.ts`, which opens the SQLite database of the phone cache and keeps no secret.

The tests use only the checked-in files and need no credentials or network access.

## Look at it

With no pairing, the app opens the Connect to Billy screen. To pair with a local Worker, follow the manual check in [the agent guide](agent.md#mobile-channel-pairing-and-the-device-socket). Check these points:

- The camera permission text shows.
- A scan of the QR code pairs, and a paste of the link pairs.
- A used or a wrong code shows its message, and "Try the scanned code again" shows after a failed scan.
- In a development build, an "Open in Billy" link from the Connect your phone page opens the app and pairs. A used link shows its message and "Try the link again". A paired app opens the chat and ignores the link. Expo Go does not open `billy://` links.
- The chat has no header, and its first message shows below the status bar, not under it. The status pill at the top hides once the socket is connected.
- When the Worker stops, the pill shows "Offline, trying again". When the Worker runs again, the pill hides.
- After the app restarts, it opens the chat with no new pairing.

Then check the text chat ([Mobile Channel](../areas/mobile-channel.md#text-chat)) with the same local Worker (fake model):

- A text in the app shows faded until the next sync brings its stored item, then normal. "Billy is typing…" shows while the Turn runs, and Billy's answer then shows in the app.
- A text from Telegram to the same Owner gets its answer in Telegram, and the app shows both Turns in order, the Telegram Turn under the app Turn.
- The top of the chat shows "Earlier messages are in Telegram" when the whole transcript is loaded and the Owner has written in Telegram. For an Owner with only the app (`pnpm control owner add` with no `--telegram-user`), the line does not show. With more than 30 items, a scroll to the top loads the older page.
- Offline (airplane mode, or the Worker stopped): the chat still shows its history after an app restart. A text sent offline shows faded. When the network comes back, it sends once and gets one answer.
- Send a text offline, close the app, and open it again. The text sends after the connect.
- With the app closed, send a Telegram text to the same Owner. Open the app: the Telegram Turn shows under the "Unread" line.
- On the lab screen, send a Telegram text: the banner "Billy wrote" shows the answer, and a tap opens the chat.

Then check device management ([Mobile Channel](../areas/mobile-channel.md#device-management)) with the same local Worker and two paired iPhones, or one iPhone and a Device of `pnpm control device chat --url http://127.0.0.1:8787 --owner <ownerId>`:

- Devices in the ... menu at the top right opens Devices. "This iPhone" shows its name and date, and "Other devices" lists the other Device.
- Revoke on the other Device asks to confirm, then removes it from the list. A second iPhone that was revoked goes back to Connect to Billy at once.
- `pnpm control device revoke --owner <ownerId> --device <deviceId>` of this iPhone brings the app back to Connect to Billy. After a new pairing, the chat shows no history from before.
- Revoke this iPhone while it is offline (airplane mode), then turn the network on: the app goes back to Connect to Billy at its next connect.
- "Unpair this iPhone" asks to confirm, then goes back to Connect to Billy. With the Worker stopped, it asks "Unpair anyway?".
- Ask Billy in the app for your devices (with the fake model, send `show devices`). A "Your devices" button opens the page in an auth session, and its Revoke button revokes one Device.

Then check the Owner proof link ([Mobile Channel](../areas/mobile-channel.md#owner-proof-link-in-the-app)) with the same local Worker:

- Ask Billy in the app to connect your phone (with the fake model, send `connect phone`). A "Connect your phone" button shows after the reply.
- A tap opens the Connect your phone page of the Worker in a sheet of the app (an auth session), with no Telegram login. "Show the pairing code" shows a QR code.
- An MCP Connect button (with the fake model, send `connect: test_server` to a Worker with `MCP_TEST_SERVER_URL`) opens the consent page in the same sheet. On a real Instance with Notion, the sign-in at Notion ends with the "Connected" page, and Billy writes "Connected Notion" in the chat.
- With the Worker stopped, a tap shows "Billy did not answer" and opens nothing. Then check reactions, reply quotes, and documents ([Mobile Channel](../areas/mobile-channel.md#reactions-reply-quotes-and-documents)) with a real Instance or a local Worker whose fake model reacts:

- Billy's reaction shows as a badge on the Owner message, for a message from the app and for one from Telegram.
- A long press on a message of the app shows "Reply to" above the Composer; the cross cancels it. A sent reply shows the quote in the faded bubble and after the sync. A message from Telegram offers no reply.
- A late answer of Billy, and an Owner reply in Telegram, show the quoted message; a quote of a message from before the deploy shows "Earlier message".
- A tap on Details of an Approval in Telegram adds a file item in the app. A tap on the file opens it in Quick Look, and its share button shares the file. With VoiceOver, the file item is a button, and a message of the app has the action Reply.

Then check Approvals in the app ([Mobile Channel](../areas/mobile-channel.md#approvals-in-the-app)) with the same local Worker: send `todo: buy milk`, then `offer drop: milk`. The card shows "Drop it" as a card button, the same button as the set cards of the prototypes. A tap disables it, the card then shows `Selected "Drop it", done` with no buttons, and Billy's reply follows. With the same Owner in Telegram, a Telegram Approval shows only as Billy's text in the app.

Then check Billy Pages ([Billy Pages](../areas/billy-pages.md#the-app)) with the same local Worker and the messages of [the agent guide](agent.md#billy-pages):

- The card in the chat shows the picture, the name, and "Open". The local Worker needs Google Chrome for the picture. A tap opens the page.
- Log a new entry in the chat and open the page again: it shows the old value for a moment, then the new one. Pull down, and tap Refresh: the time at the foot changes.
- Pages in the ... menu shows Progress first, then the pages, the last used first. The search field stays at the top. Type a part of a name with no accents: only the pages with it stay. Cancel brings all of them back.
- Tap "Ask Billy about this page": the chat opens, and the bar above the Composer shows the name of the page. Send "remove the second one" about a page from `job: page`: the message shows the name as its quote, and a new card comes. The earlier card opens the new version. Send "undo that": the page shows both items.
- Turn on airplane mode, close the app, and open the page from Pages: it shows its last values with their time, and the foot says that Billy did not answer.
- Send `hostile page` and tap everything on that page: only the link of its data opens, in Safari.
- Forget the Routine: the app shows no copy of the page after its next connect, also offline.
- Check dark appearance when the app has it, a large text size, and VoiceOver on the card and the page.

Then check the live view ([Mobile Channel](../areas/mobile-channel.md#the-live-view)) with the same local Worker and Google Chrome ([the agent guide](agent.md#the-live-view)):

- Ask for a look-up that needs the browser, and tap Show me: the screen shows the page and the line about the step, and the picture changes.
- Zoom in with two fingers and move the picture. The next pictures keep the zoom and the place.
- Go to the home screen for some seconds and come back: the picture is faded until a new one comes.
- Tap Stop: the view says that the work stopped.
- With VoiceOver: the state and the line are read, and Stop is a button with its name.

### Live check on a real Instance

The same text chat checks with a real Instance need its Worker URL, an Owner on it, and `OPERATOR_TOKEN` for `pnpm control device pair --url <Worker URL> --owner <Owner Id>`. Each text makes a real model call, which costs money, and a pairing on a deployed Instance is a protected action: get the approval of the repository owner first ([decision 0037](../decisions/0037-agent-merge-and-automations.md)).

Run `pnpm --filter @repo/mobile start`, scan the QR code with Expo Go on an iPhone, and check the chat in light and dark appearance: Billy's bubbles on the left with the avatar on the last bubble of a group, the person's bubble on the right, small corners where bubbles of one sender meet, time separators, and text that scales with Dynamic Type. Type in the field: the send button shows, the keyboard lifts the Composer, and Send adds your bubble. The paperclip menu left of the field adds a photo from the camera or the library, or a file, and the microphone button records a voice memo. Each one shows as your faded bubble, then as your bubble with the file name, and Billy answers about it. Turn on airplane mode, attach a photo, close the app, open it, and turn airplane mode off: the photo is sent once. The chat has no header and no talk button. Future ideas in the ... menu at the top right opens all prototypes on one screen (the Receipt, the Daily Brief, and the other future cards). The simulator needs a Mac with Xcode and is not required.

Verification never builds with EAS, never signs, and never submits to the App Store.
