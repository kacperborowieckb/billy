# Mobile Channel

The current rules for the Mobile Channel: Pairing, Devices, the device socket, text chat, and the Display transcript. The design is in [decision 0092](../decisions/0092-mobile-channel.md). Terms follow [CONTEXT.md](../../CONTEXT.md). The tickets under [#578](https://github.com/kacperborowieckb/billy/issues/578) build the Mobile Channel in steps. This doc holds only the rules that are built. The app adapter sends texts and reactions. The app does not show reactions yet ([#588](https://github.com/kacperborowieckb/billy/issues/588)). The adapter fails a send of Approval buttons, a document, or an Owner proof link until the tickets of those functions build it.

## The contract

- **One package.** `packages/contracts` (`@repo/contracts`) holds the protocol between the app and the agent in Effect Schema: the pairing link, the pair request and its answer, the device authorization, and the socket frames. The agent and the app import it. There is no other schema library for the protocol.
- **The pairing link.** `billy://pair?instance=<Instance URL>&code=<code>`. The QR code holds the same link.
- **The Instance URL scheme.** The Instance URL is an origin with no path. It uses `https`. It can use `http` only for this machine, a private network address (10/8, 172.16/12, 192.168/16), or a `.local` name. Then a code or a device secret never goes in clear text over the internet.
- **The Instance URL form.** The host is lowercase. The port has no leading zero and is not the default port of the scheme. So the Instance URL is the same text as its origin.
- **Refused links.** The contract refuses a pairing link when one of these conditions is true:
  - The port is above 65535.
  - The IPv4 address is not four numbers from 0 to 255.
  - The last label of the host name does not start with a letter.
  - The link has a bad percent escape.
- **The pairing code.** 20 characters of the lowercase Crockford base32 alphabet (100 bits).
- **The device credential.** A Device id of 16 random bytes and a device secret of 32 random bytes (256 bits), both in base64url. The app sends both as `Authorization: Bearer <deviceId>.<secret>`.
- **The socket frames.** The server sends `Connected` (with the Device id) when the socket opens and `Pong` for each `Ping`. A frame that does not decode closes the socket with code 1008. A frame that the Personal Agent cannot answer (for example, a failed read of the transcript) closes the socket with code 1011, so the app connects again and starts a new sync. The text chat frames are in [Text chat](#text-chat).
- **The client message id.** A UUID v7 that the app makes for each Owner text (`clientMessageIdOf` in `@repo/contracts/transcript`). The contract refuses an id of another UUID version.

## Pairing

- **The code.** The Operator CLI runs `pnpm control device pair --owner <ownerId>`. It calls the Operator route `POST /operator/pairing-codes`, which makes a one-time code that is valid for 10 minutes. The Directory stores only the SHA-256 hash of the code (`pairing_codes`). A new code also deletes the expired codes. The CLI prints the link, the code, and a QR code of the link. `--instance-url` sets the Instance URL in the link; the default is the Worker URL.
- **The pair.** The app sends the code and its device name to `POST /app/pair`. In one D1 batch, the Edge adds the Device (`devices`) and its Channel Identity `app:<deviceId>` for the Owner of the code, only when the code is stored and not expired and the Owner is active, and deletes the code. The answer is the Device id and the device secret. The app sends the pair request with no redirect and refuses an answer from another URL, so the code goes only to the Instance of the link. The scanner reads a QR code once. After a failed pair, the screen shows the message and a button that tries the scanned code again.
- **Refusals.** A wrong, expired, or used code pairs nothing and answers 401 `code_refused`. A body that does not decode answers 400 `invalid_request`.
- **The device secret.** The Edge makes it. The Directory stores only its SHA-256 hash (`devices.secret_hash`). The secret has 256 random bits, so a fast hash is enough. The app keeps the Instance URL, the Device id, and the secret in the iOS Keychain (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
- **The Instance URL in the app.** The app takes it from the link. The app config `extra.hostedInstanceUrl` is the default for a bare code. It is empty until the hosted product exists, so the app accepts only a whole link now.

## Pairing from Telegram

- **The tool.** When the Owner asks Billy to connect a phone, the model calls `connect_phone` (Risk Class `read`). It is offered in Owner message Turns of a Channel that shows Owner proof links (`showsOwnerProofLinks`), and never in a Proposal. The app does not show them yet ([#589](https://github.com/kacperborowieckb/billy/issues/589)), so an app Turn does not offer the tool. It changes nothing. It stores a request for the Turn (`pairing_button_requests`, the Event id only).
- **The button.** After the outcome of the Turn (a reply or a reaction) is confirmed, code takes the request and sends a "Connect your phone" button through the Channel capability Owner proof link (`sendOwnerProofLink`). Telegram uses a `login_url` button to `EDGE_PUBLIC_URL` plus `/app/connect`. The link holds no Owner data. If the button cannot be sent, code sends a text that asks the Owner to ask again. A failed or unconfirmed outcome sends no button, as for the MCP Connect button. The model never writes a link or a code.
- **GET shows, POST makes.** `GET /app/connect` checks the Telegram login data in the same way as the MCP consent page: the HMAC-SHA256 signature with the key SHA-256(bot token), an `auth_date` not older than 10 minutes and not more than a minute in the future, and a Telegram user id that is the Channel Identity of an active Owner in the primary Directory database. It shows a page with a "Show the pairing code" button and makes no code. The POST repeats the login fields and checks them again, with no cookie.
- **One login, one code.** The POST makes a pairing code for the Owner of the login, with the same rules as the CLI code: 10 minutes, one use, only the SHA-256 hash in `pairing_codes`. In the same D1 batch, the Directory adds the code only when the SHA-256 hash of the login `hash` (lowercase) is not in `used_owner_proofs`, and records it there for 12 minutes, which is longer than a login stays fresh (10 minutes, a minute of clock skew, and the rounding to seconds). A second POST with the same login gets no code. A new code also deletes the expired codes and the expired login proofs. The batch adds the code only for an Owner whose status is active, so a suspension after the login check makes no code.
- **The page.** It shows the pairing link `billy://pair?instance=<Instance URL>&code=<code>` as a QR code (inline SVG, quiet zone of 4 modules) for a phone that scans it on a computer, and as an "Open in Billy" link for the iPhone with the app. The Instance URL is the origin of the request; an origin that the contract refuses makes no code. The pages are `no-store`, send no referrer, and cannot be framed.
- **A forwarded button.** A `login_url` button proves the Telegram account that presses it. A login of another Telegram account that is not an Owner gets no code. A login of another Owner gets a code only for that Owner, never for the Owner who forwarded the button.
- **Refusals.** A login that fails a check, a suspended Owner, and a used login answer 403 with one error page and make no code. Each writes the Operator metric `refused` with `owner_proof_refused`.
- **The app.** The app opens `billy://pair?instance=…&code=…` at the route `pair`. With no pairing, it goes to Connect to Billy, which pairs with the link at once. After a failed pair, the screen shows a button that tries the link again. A link that comes while a pair runs waits until the pair ends. A paired app ignores the link and opens the chat. Expo Go does not open `billy://` links, so the link needs a development build; the QR code works in Expo Go.

## The device socket

- **The route.** The app opens a WebSocket to `GET /app/socket` with the device authorization. The Edge reads the Device from the primary Directory database (never a read replica, so a deleted Device or a suspended Owner cannot connect from a stale copy), compares the hash of the presented secret with the stored hash in constant time, and forwards the upgrade to the Personal Agent of the Owner of that Device. A missing, wrong, or unknown credential, or the secret of another Device, answers 401. A request with no upgrade answers 426. A Device of a suspended Owner answers 403.
- **One Owner.** The Edge takes the Owner Id only from the Device row. An `app:` Channel Identity resolves only to the Owner of its Device.
- **The Personal Agent.** `PersonalAgent` uses the hibernating WebSockets of the `agents` SDK. The Edge sets the header `X-Billy-Device-Id` and removes the authorization; only Worker code can reach the Durable Object. The socket gets the tag `device:<deviceId>`, so a later revoke can close the sockets of one Device. The SDK sends no protocol message (identity, state, MCP list) on this socket, and the socket is read-only for the SDK state.
- **The app.** A line under the native navigation bar of the chat shows "Connecting…", "Connected" (after the `Connected` frame), or "Offline, trying again". The app opens the socket again after 2 seconds, and doubles the wait up to 30 seconds.

## Text chat

- **An Owner text.** The app sends `SendText` with its client message id and the text (1 to 4096 characters, not only white space). The Personal Agent makes an `OwnerMessage` Event with the Channel `app`, the client message id as its `channelUpdateId` and its `channelMessageId`, the conversation id `app` (all Devices of an Owner share it), and the time of receipt as `sentAt`. It stores the Event like a Telegram message and answers `TextStored`. A resend with the same id answers `TextStored` again, and the unique pair (Channel, `channelUpdateId`) of the Inbox drops it, so it makes no second Event and no second Turn.
- **The answer.** The Turn takes the app adapter from the Channel of its Event. A text from Billy is an item of the Display transcript. The send is `Confirmed` when the item is stored, and its `channelMessageId` is the item id. After a reset between the stored item and the record of the send, recovery finds the app text of the Turn in the Display transcript, records the send with the item id, and settles the Turn as sent. For a failure notice, recovery records the notice as sent the same way, and the Event stays failed. A reaction is stored the same way and keeps the id of the message that it reacts to. The app uses the reaction list of Telegram, so the model sees one `reactionChoices`.
- **Not built yet.** A send of Approval buttons, an Approval edit, a document, or an Owner proof link to the app fails as `Failed` with a reason. The tickets [#587](https://github.com/kacperborowieckb/billy/issues/587), [#588](https://github.com/kacperborowieckb/billy/issues/588), and [#589](https://github.com/kacperborowieckb/billy/issues/589) build them.
- **Typing.** Acknowledge sends the frame `Typing` to each open socket of the Owner, with `afterCursor`, the newest cursor of the Display transcript at that time (no `afterCursor` when the transcript is empty). When the cursor cannot be read, no frame is sent and the failure is logged. A resend of a stored app text shows no typing. The app shows "Billy is typing…" for 6 seconds after the newest `Typing` frame, or until it receives an app text from Billy with a cursor above `afterCursor`. A Telegram text, or an app text at or below that cursor, does not end it.
- **The frame only tells the app to sync.** After each stored item, the Personal Agent sends `TranscriptChanged` to each open socket. A frame that fails is logged and does not change the Delivery. A frame that does not arrive loses nothing: the app reads the transcript again after each connect and after each `TranscriptChanged`.

## The Display transcript

- **The store.** The table `display_transcript_items` of the Personal Agent. Each item has a cursor (an integer that grows with each item), an item id, a kind, the Channel, a channel message id, the text (the emoji of a reaction), the Event id of its Turn when it has one, and the time it was stored. Compaction never touches it. It starts empty at deploy, with no backfill.
- **Kinds.** `OwnerText` (an Owner message of any Channel), `BillyText` (a text from Billy), and `BillyReaction` (a reaction from Billy on a message of the Owner).
- **Writers.** An Owner message of any Channel is stored in the same transaction as its Inbox Event, and only when the Event is new. The app adapter stores each text and reaction of Billy. The Telegram adapter stores each text, each text with Approval buttons, the text of each Owner proof link, and each reaction that Telegram confirmed, so the app shows the Telegram Turns and the Proactive Messages that went to Telegram. A failed store after a confirmed Telegram send is logged and does not change the Delivery. A send with no visible text (for example, Approval buttons only) stores no item. A Telegram text in several parts is one item with the whole text. When a later part fails, the Telegram adapter gives the start of the text up to the end of the last part that Telegram confirmed (`confirmedPart` of the failed Delivery), and only that start is stored.
- **The Turn of an item.** A send through the Delivery records the Event id of its Turn on the item. [Forget](#forget) uses it.
- **Sync.** The app sends `ReadNewest`, `ReadBefore` with a cursor, or `ReadAfter` with a cursor. The answer is a `Page` frame with at most 30 items in cursor order, the read that it answers, and `hasMore`: older items exist for `ReadNewest` and `ReadBefore`, newer items exist for `ReadAfter`. The app reads the newest page first, reads after its newest item after each connect and each `TranscriptChanged`, until `hasMore` is false, and reads older pages when the Owner scrolls to the top. The app runs one sync at a time: a `TranscriptChanged` during a sync starts one more sync after it ends, so two newest pages never leave a gap between them.
- **The start of the transcript.** When the app has read the oldest item, the top of the chat shows "Earlier messages are in Telegram".

## The app chat

- The chat shows the Display transcript in cursor order, with a time line at the start and after each gap of 30 minutes.
- A sent text shows at once, faded, until its stored item arrives. When the socket closes before `TextStored`, the app sends the text again with the same client message id after the next connect. This copy is kept only in memory.
- While the socket is not connected, the Composer shows no Send button. The offline ticket ([#584](https://github.com/kacperborowieckb/billy/issues/584)) adds the outbox for texts written offline and the phone cache.
- An older page that a closed socket never answered can be read again after the next connect.
- The Composer has no attach menu and no voice memo button in the live chat, because the Mobile Channel takes only text now.

## Abuse limits

- **Two Rate Limiting bindings.** `PAIRING_RATE_LIMIT` (10 attempts in 60 seconds) and `DEVICE_SOCKET_RATE_LIMIT` (30 connects in 60 seconds).
- **The Connect your phone page.** A POST counts in `PAIRING_RATE_LIMIT` for its IP address (`connect-ip:<address>`) before the login check, and for its Owner (`connect-owner:<ownerId>`) after the login check. These keys are not the keys of a pair attempt, so code requests never use up the pair attempts of the same IP address. A POST over a limit answers 429 and makes no code. A GET makes nothing and has no limit.
- **Keys.** A pair attempt counts for its IP address (`CF-Connecting-IP`) and for the hash of its code. A connect counts for its IP address before the secret check, and for its Device id only after the secret check passes. A connect carries no code, so the Device id is its second key. Wrong secrets for a Device id therefore count only against their IP addresses and cannot lock out the real Device. A request over a limit answers 429 (`too_many_attempts` for a pair) and stores nothing.
- **Metric.** Each refusal writes the Operator metric `refused` with `rate_limited`, `pairing_code_refused`, `owner_proof_refused`, `bad_device_secret`, or `owner_not_active`.
- The Cloudflare limits count for each location, not globally. They stop guessing, not a distributed attack.

## Forget

- The tables `devices` and `pairing_codes` are in the storage manifest with the treatment `delete` by `owner_id`. A Forget of picked items has no id in these rows and does not touch them.
- The table `used_owner_proofs` is in the storage manifest with the treatment `delete` by `owner_id`. The Personal Agent table `pairing_button_requests` holds only Event ids and is kept.
- `Directory.forgetDevices` deletes the Devices of an Owner, their `app:` Channel Identities, the open pairing codes, and the used login proofs. Forget-me for the account calls it. Forget-me itself is not built yet ([decision 0089](../decisions/0089-forget-contract-and-storage-manifest.md)).
- The rate limit bindings are manifest entries with the treatment `keep`: their counters end after 60 seconds.
- The table `display_transcript_items` is in the storage manifest with the treatment `delete` by `event_id` and `text`, and the export `rows`. A Forget of picked items deletes the items of the Turns in its plan and each item whose text holds a forgotten id (`test/forget-executor.test.ts` reads every table, and seeds an item that holds a forgotten Note id with no Turn).

## Deploy

The Directory migration `20261204180757_devices` adds the two tables, and `20261204204218_used_owner_proofs` adds `used_owner_proofs`. Apply the Directory migrations with `wrangler d1 migrations apply` before a deploy of this change. The Personal Agent migration `20261204212850_display_transcript` adds the Display transcript; each Personal Agent applies it when it wakes.

## Why

- A device secret needs no password and no Telegram login, and it works in Expo Go ([0092](../decisions/0092-mobile-channel.md)).
- The Edge keeps no Owner data. The socket lives on the Personal Agent, which already has hibernating WebSockets ([0092](../decisions/0092-mobile-channel.md)).
- Only hashes of codes and secrets are stored, so a copy of the Directory cannot pair or connect a Device.
- The Display transcript holds what the Owner saw, not model history. The Conversation holds steps and Stubs that the Owner never saw, and Compaction shortens it ([0092](../decisions/0092-mobile-channel.md)).
- A frame that only says "sync" cannot lose a message: the stored item is the truth, and every connect reads it again.
