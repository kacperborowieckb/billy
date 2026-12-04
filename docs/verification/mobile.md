# Mobile verification

Run `pnpm --filter @repo/mobile verify`. It runs `tsc` (types), `map --check` (the [Feature Map](mobile-feature-map.md), built from the route list that Expo Router makes for iOS from `apps/mobile/app`, must be up to date; run `pnpm --filter @repo/mobile map` after a route change), `expo export --platform ios` (Metro must bundle the app, with the tokens and the mascot portrait), and the tests in `apps/mobile/test`. The tests check:

- No color is written by hand in `apps/mobile/app` or `apps/mobile/src`: colors come from `@repo/tokens`.
- The Expo config names the app "Billy" and its icon file exists.
- The app has a root layout and a home screen.
- The pairing store reads and writes the Keychain with the access `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, the pairing state saves through it, and no other source file uses a store (`expo-secure-store`, AsyncStorage, `localStorage`, `expo-sqlite`, `expo-file-system`).

The tests use only the checked-in files and need no credentials or network access.

## Look at it

With no pairing, the app opens the Connect to Billy screen. To pair with a local Worker, follow the manual check in [the agent guide](agent.md#mobile-channel-pairing-and-the-device-socket). Check these points:

- The camera permission text shows.
- A scan of the QR code pairs, and a paste of the link pairs.
- A used or a wrong code shows its message, and "Try the scanned code again" shows after a failed scan.
- In a development build, an "Open in Billy" link from the Connect your phone page opens the app and pairs. A used link shows its message and "Try the link again". A paired app opens the chat and ignores the link. Expo Go does not open `billy://` links.
- The line under the navigation bar of the chat shows "Connected".
- When the Worker stops, the line shows "Offline, trying again". When the Worker runs again, it shows "Connected".
- After the app restarts, it opens the chat with no new pairing.

Run `pnpm --filter @repo/mobile start`, scan the QR code with Expo Go on an iPhone, and check the chat in light and dark appearance: Billy's bubbles on the left with the avatar on the last bubble of a group, the person's bubble on the right, small corners where bubbles of one sender meet, time separators, the confirmation footers (status left, Undo right) and the buttons under a message that asks something (they fade out on a tap and the footer shows the outcome), and text that scales with Dynamic Type. Tap the paperclip for the native menu (Photo Library, Take Photo, Choose File) and check that a pick shows as your bubble. Tap the mic, record, and send or discard it, then play the memo from its bubble. Type in the field: the plus button becomes a forest send button, the keyboard lifts the Composer, and Send adds your bubble. Scroll the chat to the Receipt and the Daily Brief and try each row: open an event, answer the lunch proposal, close, snooze or ask Billy about an Open Loop. The sparkles button opens all prototypes on one screen, and the waveform button opens the voice sheet. The simulator needs a Mac with Xcode and is not required.

Verification never builds with EAS, never signs, and never submits to the App Store.
