# Mobile app

The iOS app for Billy: an Expo (React Native) app with Expo Router ([decision 0043](../../docs/decisions/0043-mobile-app-stack.md)). With no pairing, the app opens the Connect to Billy screen: scan the QR code or paste the link that `pnpm control device pair` prints, or that the Connect your phone page shows after the Owner asks Billy in Telegram. The "Open in Billy" link of that page opens the route `pair`, which pairs at once (a development build is needed, because Expo Go does not open `billy://` links). The app keeps the device secret in the Keychain and shows the state of its socket to the Personal Agent in a line under the navigation bar of the chat. The chat is live: a text goes to Billy over the socket, Billy's answer comes back in the app, and the chat shows the Display transcript, also the Turns from Telegram ([Mobile Channel](../../docs/areas/mobile-channel.md)). The chat shows Billy's reactions on the message that they react to, reply quotes, and Billy's documents as file items that open in Quick Look with the share button. A long press on a message of the app starts a reply. The Owner can also send a photo, a PDF, an audio file, or a voice memo, which uploads to Billy and waits on the phone while it is offline. [Decision 0092](../../docs/decisions/0092-mobile-channel.md) designs the Mobile Channel, and the tickets under [#578](https://github.com/kacperborowieckb/billy/issues/578) build it.

The chat works offline. A phone cache keeps the history of the last 90 days. A text written offline waits in the outbox. A reconnect syncs each missed message. Other screens show a "Billy wrote" banner, and the chat shows an "Unread" line.

The chat has no header. The ... button at the top right opens a menu with Pages, Devices, Allowed without asking, and Future ideas. Allowed without asking lists each live Grant with its use count and last use and revokes one ([Mobile Channel](../../docs/areas/mobile-channel.md#allowed-without-asking)). The Pages screen lists Progress first, then each page that Billy made, the last used first. One page screen shows any page with its current values, and offline with its last values ([Billy Pages](../../docs/areas/billy-pages.md#the-app)). The button Show me under a message opens the live view of a Background Job: the open browser with zoom, one line about the step, and Stop ([Mobile Channel](../../docs/areas/mobile-channel.md#the-live-view)). The Progress screen shows each Routine with its pinned Metrics as metric tiles, with choice chips to pick one Routine; Billy computes every number, and the phone cache keeps the newest list for offline use ([Routines](../../docs/areas/routines.md#the-progress-screen)). The Devices screen lists the paired Devices of the Owner, revokes another Device, and unpairs this iPhone. When this Device is revoked, unpaired, or forgotten, the app deletes its Keychain pairing, its phone cache, and its opened document, and opens Connect to Billy.

```sh
pnpm --filter @repo/mobile start    # dev server on the local network (Expo Go)
pnpm --filter @repo/mobile verify   # typecheck, iOS bundle, and tests
```

## Run it on an iPhone, free

1. Install Expo Go from the App Store.
2. Run the `start` command and scan the QR code with the iPhone camera. The phone and this machine must share a network. When they do not, run `pnpm --filter @repo/mobile exec expo start --tunnel`.

The page screen uses `react-native-webview`, which is in Expo Go for SDK 58 ([Expo docs](https://docs.expo.dev/versions/v58.0.0/sdk/webview/)). So it needs no development build and no Apple Developer account. To get the Billy Pages screens on an iPhone:

1. On the machine that runs the dev server, get the newest `main` and run `pnpm install`. The web view package is new.
2. Run `pnpm --filter @repo/mobile start` and scan the QR code with the iPhone camera. The app opens in Expo Go with its pairing.
3. The Instance must have the routes of `/pages` (`GET /pages/list` is the newest). With an older Instance, Pages shows Progress and "Billy did not answer".
4. Ask Billy for a page, then tap Open on its card, or open Pages in the ... menu.

Expo Go cannot run `expo-widgets`, so widgets and Live Activities need a development build later. A development build for a real device needs a paid Apple Developer account.

## Where things come from

- Colors, type, spacing, radii, and sizes: `@repo/tokens/theme.json`, through `src/theme/theme.ts`. Never write a value by hand. The tests refuse a hand-written color.
- Billy's portrait: `@repo/mascot`.
- Bubble, Card, Composer, and Avatar follow [the component contracts](../../docs/product/components.md).

## Layout

- `app`: Expo Router routes (`_layout.tsx`, `index.tsx`, `connect.tsx` (Connect to Billy), `pair.tsx` (the `billy://pair` link), `devices.tsx` (the Devices screen), `progress.tsx` (the Progress screen), `grants.tsx` (the Allowed without asking screen), `pages/index.tsx` (the Pages screen), `pages/[page].tsx` (the page screen), and `lab.tsx`, a screen of future component ideas that Future ideas in the ... menu opens).
- `src/blocks`: reusable building blocks (item row, section, choice chips, source chip, metric tile, undo toast). `app/detail.tsx` is the native sheet that a source chip opens.
- `src/lab`: the future component prototypes (Brief, Proposal, Open Loops, Receipt, memory, proactivity, voice). Bubble can show the Daily Brief and the Receipt as rich cards under a Billy message (`src/chat/rich-card.tsx`), but the live chat has no such message yet; the lab screen shows them. The Brief (`src/brief`) combines the day, the Open Loops and a waiting decision in one card. They are ideas for discussion, not part of the product yet.
- `src/progress`: the Routine chips and state text of the Progress screen (`progress-choices`) and the progress list from the socket and the phone cache (`use-routine-progress`).
- `src/pages`: Billy Pages: the requests with the Device authorization (`page-requests`), the kept values and the list (`page-cache`), the order of last and current values (`open-page`), the start of an Update (`page-update`), and the web view (`page-web-view`).
- `src/live-view`: the live view of a job (`app/live/[job].tsx`): the requests with the Device authorization (`live-requests`), the state of the screen (`live-screen-state`), the start and the end of the watch (`use-live-view`), and the picture with zoom (`live-picture`). The rules of the view come from `@repo/billy-page/live-watch`.
- `src/pairing`: Pairing with `@repo/contracts`: the pairing link or code, the pair call, the Keychain store, the pairing state and its end, the device list and revoke calls (`devices.ts`), and the device socket hook.
- `src/theme`: the theme from the tokens and the color scheme hook.
- `src/chat`: `bubble` (with group corners and a faded sent text), `set-card` (the confirmation footer and the buttons), `time-separator`, `composer`, `avatar`, `timeline` (groups messages), `transcript-state` (the chat state from the Display transcript pages and the sent texts, with reactions, quotes, and documents), `use-transcript-chat` (the socket frames, the sync by cursor, the outbox, typing, document reads, and Approval presses), `message-quote` and `reply-bar` (the reply quote in a bubble and above the Composer), `reaction-badge`, `typing-bubble` (Billy's typing bubble with three dots), `open-document` (one temporary file in the cache for Quick Look), `attach-menu`, `pending-file`, `pending-messages`, `attachment-store`, `upload-file`, and `use-file-sends` (the files of the Owner and their upload), `phone-cache` (the items of 90 days, the outbox, and the read cursor in `expo-sqlite`), `read-marker` (the unread line), `chat-provider` (the chat state above the screens), `use-screen-data` (the Progress and Grant lists from the socket), `billy-wrote-banner`, `unread-line`, `page-card` (the picture and the Open button of a Page card), `approval-card` (an Approval message with native buttons), and `approval-state` (the buttons of each kind of Pending Approval and the state of a press).
