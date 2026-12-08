# 0092: The mobile app is a second Channel next to Telegram for the same Owner

Status: accepted

Date: 2026-12-04

This record answers [#578](https://github.com/kacperborowieckb/billy/issues/578). The ticket is [#580](https://github.com/kacperborowieckb/billy/issues/580). The repository owner and an agent made the decisions together on 2026-12-04.

It changes one sentence of the Channels section of [0004](0004-owners-and-channels.md): "The Owner chooses Telegram or the mobile app." After this record, one Owner can use Telegram and the mobile app at the same time. All other rules of 0004 stay in force. For example, each Owner has one Personal Agent, and there is no web app for Owners.

The work is iOS only. The tickets under #578 build it in steps. Until a step is built, its rules below are accepted but not true in code. Each step updates its [area doc](../areas/README.md) when its rules become true.

[0097](0097-answer-a-card-in-any-channel.md) supersedes the rule that an Approval press is valid only in the Channel that showed the Approval message. All other rules of this record stay in force.

[0106](0106-file-intake.md) changes the Trust Level of attachments from a paired Device and adds their upload.

## Decision

### Channels for one Owner

- **Both Channels for one Owner.** The Directory maps `telegram:<id>` and `app:<deviceId>` Channel Identities to one Owner Id. All Channels of an Owner share one Conversation.
- **Answer in the source Channel.** A Turn takes its Channel from its Event. The Turn services build the Channel adapter for each Event, not once for the Personal Agent. An Approval press is valid only in the Channel that showed the Approval message.
- **A Burst holds the messages of one Channel.** A message from the other Channel never causes a Restart. It waits and starts its own Burst after the current Turn sends.
- **An Owner Channel Conversation for each Channel.** The one record becomes one record for each Channel.
- **Several Devices.** Each Device has its own Channel Identity `app:<deviceId>`, so that the Owner can revoke one Device. All Devices of an Owner share one app conversation: an answer shows on each Device.
- **Primary Channel.** An Owner Preference that names the Channel for Proactive Messages, the Brief, Reminders, and check-ins. The default is Telegram. A setting in the app changes it, and the setting is enabled only when the Device has a working push token. When APNs says that the token is not valid and the Owner has Telegram, the Primary Channel goes back to Telegram. Billy says so there. An Owner with no Telegram keeps these messages in the Display transcript.
- **Reactions.** The app uses the same list of allowed reactions as Telegram, so the model sees one `reactionChoices`.
- **Channel parity.** One Channel contract test suite runs every function of the `Channel` contract against both adapters. Then no function exists in one Channel only.
- **Trust Level.** A message from a paired Device is `owner`. Version 1 has no forward or share input. A later share extension gives `untrusted` text, like `forwardOrigin` in Telegram.

### Transport and contracts

- **A WebSocket on the Personal Agent.** `PersonalAgent` extends `Agent` of the `agents` SDK, which has hibernating WebSockets. The Edge checks the device secret and forwards the upgrade to the Personal Agent of the Owner. The Edge keeps no Owner data. The Vercel AI SDK stays the model layer only.
- **A contracts package.** The WebSocket protocol is Effect Schema in a new workspace `packages/contracts`. The agent and the app both import it.
- **Inbound idempotency.** The app makes a UUID v7 for each Owner message. It is the `channelUpdateId` of the Event with the Channel `app`, so the unique pair (Channel, `channelUpdateId`) of the Inbox drops a resend.

### Display transcript

- **A separate store, not the Conversation.** The Display transcript holds what the Owner saw in all Channels: Owner messages, texts, reactions, Approval messages with their state, and documents. Each item has its Channel, a server id, and a cursor. Compaction never shortens it. An edit of an Approval message changes its item, and the app shows the item again.
- **Delivery in the app.** A send to the Mobile Channel is confirmed when its item is stored in the Display transcript. The socket frame and the push only tell the app to sync.
- **Start.** The Display transcript is empty when it is deployed. There is no backfill from the Conversation. The app shows "Earlier messages are in Telegram" at the top.
- **Size.** No retention limit. A text message is about 1 KB. A very active Owner adds about 20 to 40 MB in a year, far below the storage limit of a Durable Object. Files go to R2, with a reference in the Display transcript.
- **Sync.** The app gets the newest page, and older pages when the Owner scrolls, by cursor, from an index.
- **Offline.** The app keeps an outbox for messages that the Owner writes offline. The app sends them when the phone connects again. Each one keeps its client message id, so it arrives once. After a reconnect, the app syncs every item it missed. While the app is open, a new message shows live with an in-app banner. When the Owner opens the chat, an "unread" line marks the first new message.
- **Phone cache.** The app keeps a recent window (about 3 months) in `expo-sqlite`, so that the history shows offline. Forget, revoke, and unpair clear it.
- **Forget.** Forget deletes the Display transcript, the device secrets, and the push tokens, and tells a paired app to clear its cache. Each new store goes into the storage manifest of [0089](0089-forget-contract-and-storage-manifest.md).

### Pairing and Devices

- **Pairing.** The app shows "Connect to Billy". The Owner gets a QR code or an "Open in Billy" link. It holds the Instance URL and a one-time pairing code (valid for 10 minutes, one use). The app sends the code, the Edge checks it, and the app gets a device secret.
  - With Telegram: the Owner asks Billy to connect the phone. Billy sends an Owner proof link, and the Edge page shows the QR code (on a laptop) or the link (on the same phone).
  - Without Telegram: the Operator CLI makes the same code.
- **Device secret.** A random 256-bit device secret in the iOS Keychain (`expo-secure-store`, this device only). The server stores only its hash. It can rotate, and it works in Expo Go.
- **Instance URL.** The App Store app has the hosted Edge URL as its default. A self-host Instance gives its URL in the QR code or the link.
- **Abuse limits.** Rate limits on pairing attempts and on socket connects, for each IP address and each code.
- **Device management.** The settings of the app list the Devices, revoke one, or unpair this Device. For a lost phone, Billy in Telegram sends an Owner proof link to an Edge page "Your devices" with Revoke buttons. The Operator CLI can also revoke. No model tool revokes a Device. A revoke closes the open socket of that Device.
- **Owner proof link in the app.** The app opens the Edge page (for example MCP consent) in an auth session (`expo-web-browser`). It sends a token that is signed for its Device and is valid for about 2 minutes. It does not use a Telegram login.

### Push

- **Direct APNs from the Worker**, with a JWT that a `.p8` key signs. The push shows the full text of Billy; the iOS setting "Show Previews" lets the Owner hide it on the lock screen. The server stores the push token of each Device. A tap on the push opens the chat at that message.
- **A test of the path first.** The push ticket first checks that a Worker fetch can send HTTP/2 to APNs. If it cannot, the fallback is the Expo Push Service with only "Billy wrote" as the text, and the app syncs the real text.
- **Until push works, Telegram stays the Primary Channel.** Push needs the paid Apple Developer Program. Until then, Telegram gives the alert for a Proactive Message, and the app shows the message in its history, and live while it is open.

### The hosted product

- The app has real users on the hosted Instance, not only self-host Operators. Each rule above holds for the App Store app. Each rule also holds for many hosted Owners.
- **One bundle id.** The APNs key belongs to the App Store app, so the hosted Instance can push to it. How a self-host Instance pushes to the App Store app is open: a relay on the hosted side, or its own app build. The push ticket decides it.
- Sign-up in the app (for example Sign in with Apple) comes with the hosted product, in Phase 5 of [#565](https://github.com/kacperborowieckb/billy/issues/565). It gives a device secret with no Telegram and no Operator. Hosted Owners with only the app are known future work. On a self-host Instance, an Owner with no Telegram pairs with a code from the Operator CLI now.

### Code layout

Both Channel adapters stay in the channels module of the agent. There is no `plugins/` folder, because no fork needs one. The layout of [0001](0001-repository-foundation.md) follows this rule.

## Why

The Owner wants the app as a full Channel and wants to keep Telegram. A choice of one Channel would force the testers to leave Telegram before the app can push. Each new feature (Routines, check-ins, progress views) must show in both Channels from the start, so that the app view is never added later.

An answer in the source Channel keeps a conversation in the place where the Owner is. A Burst of one Channel keeps that rule simple: one Turn sends to one Channel.

The WebSocket on the Personal Agent uses what the `agents` SDK already gives, and the Edge stays free of Owner data, as [0004](0004-owners-and-channels.md) requires. A shared contract in Effect Schema keeps one schema library in the repository, and the agent and the app cannot drift.

The Conversation is model history: Compaction shortens it, and it holds steps that the Owner never saw. The app needs what the Owner saw, in full and in order, so it gets its own store. The cost of a store with no backfill is a line in the app; a backfill from model history would show wrong items.

A device secret needs no password and no Telegram login, works in Expo Go, and can be revoked for each Device. Pairing through an Owner proof link reuses a capability that the Edge already trusts.

Direct APNs keeps the full text in the push with no third party between the Worker and Apple. The test of the path comes first because the HTTP/2 path from a Worker is not proven.

## Rejected options

- **One Channel for each Owner (the rule of 0004).** The Owner must leave Telegram before the app can push, and Proactive Messages lose their alert.
- **Answer in the Channel where the Owner last wrote, or in the Primary Channel.** A conversation jumps between Telegram and the app.
- **A Burst with messages of both Channels.** Its one Turn has no single Channel to answer in.
- **One Owner Channel Conversation for all Channels.** A message in one Channel moves the reply target of the other.
- **One Channel Identity for all Devices of an Owner.** The Owner cannot revoke a lost phone alone.
- **A transport outside the Personal Agent**, for example a separate socket server or the Vercel AI SDK. The `agents` SDK already has hibernating WebSockets, and a second server would hold Owner data outside the Personal Agent.
- **Zod for the contract.** It adds a second schema library next to Effect Schema.
- **The Conversation as the store of the app.** Compaction shortens it, and it holds steps and Stubs that the Owner never saw.
- **A backfill of the Display transcript from the Conversation.** Model history cannot give back what the Owner saw.
- **A password or a Telegram login in the app.** A password is one more secret to lose, and a Telegram login excludes Owners with no Telegram.
- **A Secure Enclave key pair now.** It does not work in Expo Go. The device secret is enough until the hosted product needs more.
- **A model tool that revokes a Device.** A prompt injection could lock the Owner out. Revoke stays behind an Owner proof link, the app settings, and the Operator CLI.
- **The Expo Push Service as the first choice.** Its server sees the text of each push. It stays the fallback when the test of the path fails.
- **A `plugins/` folder for Channels now.** No fork needs it, and the move costs work with no user.

## Revisit if

- The Display transcript storage of one Owner passes 1 GB, or sync is slow. A retention setting can then come as an Owner Preference.
- The device secret is replaced by a Secure Enclave key pair.
- A self-host Instance must push to the App Store app.
