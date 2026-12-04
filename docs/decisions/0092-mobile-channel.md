# 0092: The mobile app is a second Channel next to Telegram for the same Owner

Status: accepted

Date: 2026-12-04

This record answers [#578](https://github.com/kacperborowieckb/billy/issues/578). The ticket is [#580](https://github.com/kacperborowieckb/billy/issues/580). The repository owner settled the design in a grilling session on 2026-12-04.

It changes one sentence of the Channels section of [0004](0004-owners-and-channels.md): "The Owner chooses Telegram or the mobile app." After this record, one Owner can use Telegram and the mobile app at the same time. All other rules of 0004 stay in force: one Personal Agent for each Owner, the Directory maps Channel Identities to Owner Ids, and there is no web app for Owners.

The work is iOS only. The tickets under #578 build it in slices. Each slice updates its [area doc](../areas/README.md) when its rules become true.

## Decision

### Channels for one Owner

- **Both Channels for one Owner.** The Directory maps `telegram:<id>` and `app:<deviceId>` Channel Identities to one Owner Id. All Channels of an Owner share one Conversation.
- **Answer in the source Channel.** A Turn takes its Channel from its Event. The Turn services build the Channel adapter for each Event, not once for the Personal Agent. An Approval press is valid only in the Channel that showed the Approval message.
- **A Burst holds the messages of one Channel.** A message from the other Channel never causes a Restart. It waits and starts its own Burst after the current Turn sends.
- **An Owner Channel Conversation for each Channel.** The one record becomes one record for each Channel.
- **Several devices.** Each device has its own Channel Identity `app:<deviceId>`, so that the Owner can revoke one device. All devices of an Owner share one app conversation: an answer shows on each device.
- **Primary Channel.** An Owner Preference that names the Channel for Proactive Messages, the Brief, Reminders, and check-ins. The default is Telegram. A setting in the app changes it, and the setting is enabled only when the device has a working push token. When APNs says that the token is not valid, the Primary Channel goes back to Telegram (when the Owner has Telegram), and Billy says so there. An Owner with no Telegram keeps these messages in the display transcript.
- **Reactions.** The app uses the same list of allowed reactions as Telegram, so the model sees one `reactionChoices`.
- **Trust Level.** A message from a paired device is `owner`. Version 1 has no forward or share input. A later share extension gives `untrusted` text, like `forwardOrigin` in Telegram.

### Transport and contracts

- **A WebSocket on the Personal Agent.** `PersonalAgent` extends `Agent` of the `agents` SDK, which has hibernating WebSockets. The Edge checks the device credential and forwards the upgrade to the Personal Agent of the Owner. The Edge keeps no Owner data. The Vercel AI SDK stays the model layer only.
- **A contracts package.** The WebSocket protocol is Effect Schema in a new workspace `packages/contracts`. The agent and the app both import it.
- **Inbound idempotency.** The app makes a UUID v7 for each Owner message. It is the `channelUpdateId` of the Event with the Channel `app`, so the unique pair (Channel, `channelUpdateId`) of the Inbox drops a resend.

### Display transcript

- **A separate store, not the Conversation.** The display transcript holds what the Owner saw in all Channels: Owner messages, texts, reactions, Approval messages with their state, and documents. Each item has its Channel, a server id, and a cursor. Compaction never shortens it. An edit of an Approval message changes its item, and the app shows the item again.
- **Delivery in the app.** A send to the Mobile Channel is confirmed when its item is stored in the display transcript. The socket frame and the push only tell the app to sync.
- **Start.** The display transcript is empty when it is deployed. There is no backfill from the Conversation. The app shows "Earlier messages are in Telegram" at the top.
- **Size.** No retention limit. A text message is about 1 KB, so a very active Owner adds about 20 to 40 MB in a year, far below the storage limit of a Durable Object. Files go to R2, with a reference in the display transcript.
- **Sync.** The app gets the newest page, and older pages when the Owner scrolls, by cursor, from an index.
- **Phone cache.** The app keeps a recent window (about 3 months) in `expo-sqlite`, so that the history shows offline. Forget, revoke, and unpair clear it.
- **Forget.** Forget deletes the display transcript, the device credentials, and the push tokens, and tells a paired app to clear its cache. Each new store goes into the storage manifest of [0089](0089-forget-contract-and-storage-manifest.md).

### Pairing and devices

- **Pairing.** The app shows "Connect to Billy". The Owner gets a QR code or an "Open in Billy" link that holds the Instance URL and a one-time pairing code (valid for 10 minutes, one use). The app sends the code, the Edge checks it, and the app gets a device secret.
  - With Telegram: the Owner asks Billy to connect the phone. Billy sends an Owner proof link, and the Edge page shows the QR code (on a laptop) or the link (on the same phone).
  - Without Telegram: the Operator CLI makes the same code.
- **Device credential.** A random 256-bit device secret in the iOS Keychain (`expo-secure-store`, this device only). The server stores only its hash. It can rotate, and it works in Expo Go.
- **Instance URL.** The App Store app has the hosted Edge URL as its default. A self-host Instance gives its URL in the pairing code.
- **Abuse limits.** Rate limits on pairing attempts and on socket connects, for each IP address and each code.
- **Device management.** The settings of the app list the devices, revoke one, or unpair this device. For a lost phone, Billy in Telegram sends an Owner proof link to an Edge page "Your devices" with Revoke buttons. The Operator CLI can also revoke. No model tool revokes a device. A revoke closes the open socket of that device.
- **Owner proof link in the app.** The app opens the Edge page (for example MCP consent) in an auth session (`expo-web-browser`) with a token that is valid for about 2 minutes and is signed for its device. It does not use a Telegram login.

### Push

- **Direct APNs from the Worker**, with a JWT that a `.p8` key signs. The push shows the full text of Billy; the iOS setting "Show Previews" lets the Owner hide it on the lock screen. The server stores the device token for each device.
- **A spike first.** The push ticket first checks that a Worker fetch can send HTTP/2 to APNs. If it cannot, the fallback is the Expo Push Service with only "Billy wrote" as the text, and the app syncs the real text.
- **Until push works, Telegram stays the Primary Channel.** Push needs the paid Apple Developer Program. Until then, Telegram gives the alert for a Proactive Message, and the app shows the message in its history, and live while it is open.

### The hosted product

- The app has real users on the hosted Instance, not only self-host Operators. Each rule above holds for the App Store app and many hosted Owners.
- **One bundle id.** The APNs key belongs to the App Store app, so the hosted Instance can push to it. How a self-host Instance pushes to the App Store app (a relay on the hosted side, or its own app build) is open, and the push ticket decides it.
- Sign-up in the app (for example Sign in with Apple) that gives a device secret with no Telegram and no Operator comes with the hosted product. Owners with only the app are known future work.

### Code layout

Both Channel adapters stay in the channels module of the agent. There is no `plugins/` folder, because no fork needs one.

## Why

The Owner wants the app as a full Channel and wants to keep Telegram. A choice of one Channel would force the testers to leave Telegram before the app can push. Each new feature (Routines, check-ins, progress views) must show in both Channels from the start, so that the app view is never added later.

An answer in the source Channel keeps a conversation in the place where the Owner is. A Burst of one Channel keeps that rule simple: one Turn sends to one Channel.

The WebSocket on the Personal Agent uses what the `agents` SDK already gives, and the Edge stays free of Owner data, as [0004](0004-owners-and-channels.md) requires. A shared contract in Effect Schema keeps one schema library in the repository, and the agent and the app cannot drift.

The Conversation is model history: Compaction shortens it, and it holds steps that the Owner never saw. The app needs what the Owner saw, in full and in order, so it gets its own store. The cost of a store with no backfill is a line in the app; a backfill from model history would show wrong items.

A device secret needs no password and no Telegram login, works in Expo Go, and can be revoked for each device. Pairing through an Owner proof link reuses a capability that the Edge already trusts.

Direct APNs keeps the full text in the push with no third party between the Worker and Apple. The spike comes first because the HTTP/2 path from a Worker is not proven.

## Rejected options

- **One Channel for each Owner (the rule of 0004).** The Owner must leave Telegram before the app can push, and Proactive Messages lose their alert.
- **Answer in the Channel where the Owner last wrote, or in the Primary Channel.** A conversation jumps between Telegram and the app.
- **A Burst with messages of both Channels.** Its one Turn has no single Channel to answer in.
- **One Owner Channel Conversation for all Channels.** A message in one Channel moves the reply target of the other.
- **One Channel Identity for all devices of an Owner.** The Owner cannot revoke a lost phone alone.
- **A transport outside the Personal Agent**, for example a separate socket server or the Vercel AI SDK. The `agents` SDK already has hibernating WebSockets, and a second server would hold Owner data outside the Personal Agent.
- **Zod for the contract.** It adds a second schema library next to Effect Schema.
- **The Conversation as the store of the app.** Compaction shortens it, and it holds steps and Stubs that the Owner never saw.
- **A backfill of the display transcript from the Conversation.** Model history cannot give back what the Owner saw.
- **A password or a Telegram login in the app.** A password is one more secret to lose, and a Telegram login excludes Owners with no Telegram.
- **A Secure Enclave key pair now.** It does not work in Expo Go. The device secret is enough until the hosted product needs more.
- **A model tool that revokes a device.** A prompt injection could lock the Owner out. Revoke stays behind an Owner proof link, the app settings, and the Operator CLI.
- **The Expo Push Service as the first choice.** Its server sees the text of each push. It stays the fallback when the spike fails.
- **A `plugins/` folder for Channels now.** No fork needs it, and the move costs work with no user.

## Revisit if

- The display transcript storage of one Owner passes 1 GB, or sync is slow. A retention setting can then come as an Owner Preference.
- The device secret is replaced by a Secure Enclave key pair.
- A self-host Instance must push to the App Store app.
