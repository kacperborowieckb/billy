# Mobile app

The iOS app for Billy: an Expo (React Native) app with Expo Router ([decision 0043](../../docs/decisions/0043-mobile-app-stack.md)). It is a static shell for now: one chat screen with a fixed conversation, time separators, a confirmation footer (status and Undo) with buttons under the message that answer a question, and a Composer with an attach menu (photo library, camera, files) and voice memo recording. Sending in the Composer only adds your bubble on the screen, and nothing is uploaded. With no pairing, the app opens the Connect to Billy screen: scan the QR code or paste the link that `pnpm control device pair` prints, or that the Connect your phone page shows after the Owner asks Billy in Telegram. The "Open in Billy" link of that page opens the route `pair`, which pairs at once (a development build is needed, because Expo Go does not open `billy://` links). The app keeps the device secret in the Keychain and shows the state of its socket to the Personal Agent in a line under the navigation bar of the chat ([Mobile Channel](../../docs/areas/mobile-channel.md)). The chat itself does not reach the agent yet. [Decision 0092](../../docs/decisions/0092-mobile-channel.md) designs the Mobile Channel. It has Pairing with a device secret, a WebSocket to the Personal Agent, the Display transcript, and push. The tickets under [#578](https://github.com/kacperborowieckb/billy/issues/578) build it.

```sh
pnpm --filter @repo/mobile start    # dev server on the local network (Expo Go)
pnpm --filter @repo/mobile verify   # typecheck, iOS bundle, and tests
```

## Run it on an iPhone, free

1. Install Expo Go from the App Store.
2. Run the `start` command and scan the QR code with the iPhone camera. The phone and this machine must share a network. When they do not, run `pnpm --filter @repo/mobile exec expo start --tunnel`.

Expo Go cannot run `expo-widgets`, so widgets and Live Activities need a development build later. A development build for a real device needs a paid Apple Developer account.

## Where things come from

- Colors, type, spacing, radii, and sizes: `@repo/tokens/theme.json`, through `src/theme/theme.ts`. Never write a value by hand. The tests refuse a hand-written color.
- Billy's portrait: `@repo/mascot`.
- Bubble, Card, Composer, and Avatar follow [the component contracts](../../docs/product/components.md).

## Layout

- `app`: Expo Router routes (`_layout.tsx`, `index.tsx`, `connect.tsx` (Connect to Billy), `pair.tsx` (the `billy://pair` link), and `lab.tsx`, a screen of future component ideas that the sparkles button in the header opens, and `talk.tsx`, the voice sheet that the waveform button opens).
- `src/blocks`: reusable building blocks (item row, section, choice chips, source chip, metric tile, undo toast). `app/detail.tsx` is the native sheet that a source chip opens.
- `src/lab`: the future component prototypes (Brief, Proposal, Open Loops, Receipt, memory, proactivity, voice). The chat shows the Daily Brief and the Receipt as rich cards under a Billy message (`src/chat/rich-card.tsx`). The Brief (`src/brief`) combines the day, the Open Loops and a waiting decision in one card. They are ideas for discussion, not part of the product yet.
- `src/pairing`: Pairing with `@repo/contracts`: the pairing link or code, the pair call, the Keychain store, the pairing state, and the device socket hook.
- `src/theme`: the theme from the tokens and the color scheme hook.
- `src/chat`: `bubble` (with group corners), `set-card` (the confirmation footer and the buttons), `time-separator`, `composer`, `avatar`, `timeline` (groups messages), and the fixed `sampleConversation`.
