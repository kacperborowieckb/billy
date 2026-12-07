# 0097: A File is a Document kind with its original in R2 and one Extract made at intake

Status: accepted

Date: 2026-12-07

Spec [#653](https://github.com/kacperborowieckb/billy/issues/653), ticket [#654](https://github.com/kacperborowieckb/billy/issues/654), part of [#565](https://github.com/kacperborowieckb/billy/issues/565) (Phase 2: File). The repository owner accepted the decisions of the spec on 2026-12-07.

This record has no code. It fixes the design of the first slice of File: a photo, a PDF, or a voice message that the Owner sends on Telegram or in the app. The tickets in "Later steps" build it. Until a step is built, its rules are accepted but not true in code. Each step updates its [area doc](../areas/README.md) when its rules become true.

## What this record changes in other records

All other rules of the named records stay in force.

- [0004](0004-owners-and-channels.md): nothing changes. This record is the first user of the R2 prefix `owners/{ownerId}/`, and it fixes the path of a File under it (see 2). Forget-me for an Owner still deletes the whole prefix, so it covers each File.
- [0089](0089-forget-contract-and-storage-manifest.md):
  - Section 1 gets a new entry kind, the R2 prefix, with its own Forget step and its export path (see 6). The test of section 1 reads R2 prefixes, not only R2 bindings.
  - Section 2 gets its first store outside the Personal Agent. The delete of the R2 objects is the idempotent step through `forget_runs` and the alarm that section 2 describes.
  - Section 4: `forget_preview` can also pick File ids. The expansion adds the Notes whose source is a forgotten File.
- [0090](0090-owner-cost-limit.md):
  - The check of the Owner Cost Limit runs at one more point: before each extraction, also outside a Turn (see 5).
  - At the limit, a File stays with the extract state `pending`, and code tells the Owner. Before this record, every check was at the start of a Turn.
- [0092](0092-mobile-channel.md):
  - "Version 1 has no forward or share input" stays true. A file from the app is an Owner upload, never a forward.
  - "Files go to R2, with a reference in the Display transcript" becomes the rule of this record: a Display transcript item holds the File id, its kind, and its name, never the bytes.
  - The app gets an upload path for attachments (see 7), and the mocked attachments of the app go.

## Decision

### 1. File is a Document kind

- A File is a Document kind, next to Note and Tracker. It is a file that the Owner sent: a photo, a PDF, or a voice message.
- A File has one row in the Personal Agent SQLite, with these fields:
  - the Owner Id and the file id (a UUID);
  - the kind: `photo`, `pdf`, or `voice`;
  - the media type, the byte size, and the page count when it is known;
  - the name: the file name from the Channel, or a name that code writes from the kind and the time;
  - the source Event and the Channel;
  - the origin: `owner_sent` or `forwarded`;
  - the Trust Level (see 4);
  - the version, always 1 in this slice;
  - the extract state: `pending`, `done`, `too_large`, or `failed`;
  - the Extract and its time.
- The original never goes to the model. The model reads the Extract.

### 2. The original is in R2

- One new R2 binding holds the originals of all Owners.
- The key of an original is `owners/{ownerId}/files/{fileId}/v{version}`. A later version of a File gets a new key and leaves the old one.
- The Personal Agent writes the original to R2 before it records the Event. A Channel retry of the same message writes the same key again, so the write is idempotent.

### 3. The Extract

- **One Extract for each File, made at intake.** Code makes it once, before the Turn that answers the message builds its request. A later Turn reads the stored Extract and makes no new extraction.
- **The extractor interface.** An extractor takes the original and its media type. It gives the text and the cost that it used, or a failure. A new file type needs only a new extractor.
- **Voice.** Workers AI Whisper writes the transcript.
- **Photo and PDF.** One model call, with the file as input and no tools, writes the text of the file and a short description of what it shows. It is its own Model Task, `file_extract`, on a route of the Model Route table whose model reads images and PDFs. Code stores its output with the Untrusted Content marker.
- **What the model of a Turn gets.** The Turn input holds a line for each File of the Burst: the file id, the kind, the name, and the Extract. A long Extract becomes a Stub with the file id and its length.
- **The read tool.** One `read` tool returns the Extract of a File by id, in parts when it is long. The same tool finds Files by name, date, kind, and Extract text, with keyword search like Notes. A result with a photo or a PDF Extract is Untrusted Content.
- **A failure.** When an extractor fails, the File keeps the state `failed`, and code tells the Owner that it cannot read the file now. A later read of the File by the tool tries the extraction once more.

### 4. The trust rule for attachments

- **A photo or a PDF.** Its Extract is Untrusted Content, because other people wrote its text. The Turn that reads it is `untrusted`, as for any input with Untrusted Content. The File gets no Source Connection, like a forwarded message.
- **The caption.** The text that the Owner writes with a file is an Owner message, as a text message is today. Auto-review reads it as the Owner's own words. So "remind me 30 days before the notice date" with a lease can make a Reminder, and an instruction inside the lease cannot. The Burst holds Untrusted Content, so the gate gives the Turn no Owner words. A Routine change from a caption with a photo or a PDF waits for a tap.
- **A voice message that the Owner recorded.** A Telegram `voice` message that is not forwarded, and a voice memo that the Owner records in the app, are the Owner's own words. Code puts the transcript into the Burst as Owner text, with the Trust Level `owner`.
- **A forwarded file of any kind** is Untrusted Content, as a forwarded message is today.
- **A Telegram `audio` file** is a file that the Owner did not record in the chat. It is Untrusted Content. Whisper writes its transcript, and its kind is `voice`.

### 5. Limits and cost

- **Limits.** At most 20 MB (the download limit of the Telegram Bot API), 30 PDF pages, and 10 minutes of voice. Above a limit, code keeps the File, sets the state `too_large`, and tells the Owner that it cannot read a file that long yet. Long jobs wait for Helpers.
- **A file of another type.** Code stores nothing, and tells the Owner that it reads only photos, PDFs, and voice messages now. Nothing is dropped with no answer.
- **Usage.** Each extraction writes a Usage row with its Model Task and its cost:
  - `file_extract`: the tokens and the cost of [0084](0084-model-call-cost-and-cost-budgets.md).
  - `voice_transcription`: the seconds of audio, and a cost that code computes from a price for each minute of audio. The Whisper model and its price are in one value, as a model and its prices are in a route.
- **The Owner Cost Limit.** Code checks both windows of [0090](0090-owner-cost-limit.md) before each extraction. At the limit, the extraction does not run: the File stays `pending`, and code tells the Owner. A later read of a `pending` File runs the extraction after the same check.

### 6. Forget and export

- **The manifest.** The File table has a manifest entry with the treatment `delete`. The R2 prefix `owners/{ownerId}/files/` has an entry of the new kind, R2 prefix, with its Forget step and the export `objects` (the originals with their rows).
- **Forget of picked items.** `forget_preview` can pick a File. The Forget Plan then deletes:
  - the R2 objects of the File, through a step in `forget_runs` that the alarm retries until it is done;
  - the File row and its Extract;
  - the Display transcript reference, which becomes a Stub, and the paired app clears it from its cache;
  - the Notes whose source is the File. The preview lists them.
- **The reference scan.** The file id is a UUID, so the scan of [0089](0089-forget-contract-and-storage-manifest.md) finds the Conversation rows, Traces, Notes, and Proactive Messages that hold it. A copy of the Extract with no file id in it is a copy that the scan cannot find, as 0089 section 6 says.
- **Forget-me** for the account is out of scope. It is not built.

### 7. Channels

- **Telegram.** The update schema reads `photo`, `document` (a PDF, or an image sent as a file), `voice`, `audio`, and `caption`. The Edge downloads the file through the Bot API and passes it to the Personal Agent with the Event. The Edge keeps no copy.
- **The app.** The app sends the bytes of an attachment in an upload to the Edge, with its device secret. The Edge passes them to the Personal Agent, which stores the File and returns its id. The Owner message frame then names the File ids. The upload and the frame are part of the protocol in `packages/contracts`. A resend of an upload with the same client id stores nothing new.
- **Channel parity.** The Channel contract suite proves the same intake for both Channels.

## Out of scope

Files that Billy makes (reports and PDFs), changes to a File and its versions, search by meaning, Helpers and long jobs over the limits, other file types (Word, spreadsheets, video), files from Connections (for example Gmail attachments), push of files to the Owner beyond what exists, and Forget-me for the account.

The Approval details of an Approval ([#612](https://github.com/kacperborowieckb/billy/issues/612)) stay text in a row. They are not a File.

## Why

- **The original and one Extract.** The original lets a later extractor read the file again. One Extract at intake gives each later Turn the same text at no new cost, and a question days later needs no new model call.
- **Text, not the raw file, for the model of a Turn.** The trust rules, Stubs, search, and Forget of today all work on text. A raw file in each request would cost more on each call and would need its own rules.
- **Photo and PDF are Untrusted Content.** Other people wrote the text of a lease or a receipt. If it became an Owner instruction, a document could change the Owner's data or send something.
- **A recorded voice message is the Owner's words.** The Owner said it, in place of typing it. A forwarded voice message is someone else's voice.
- **R2 for the originals.** A file of 20 MB is too large for the Durable Object storage of the Owner. R2 is the store that [0004](0004-owners-and-channels.md) planned, under the prefix of the Owner.
- **A check before each extraction.** An extraction is a model call or a Workers AI call outside the model loop, so the check at the start of a Turn does not cover it.

## Rejected options

- **The raw file in the request of each Turn.** It costs more on each call, and the rules for Untrusted Content, Stubs, and Forget would need a second form.
- **No original, only the Extract.** A better extractor could never read the file again, and the Owner could not get the file back.
- **A caption that is untrusted with its file.** "Remind me 30 days before the notice date" would always need a tap, though the Owner wrote it.
- **A photo or a PDF from the Owner as `owner`.** The Owner sent it, but other people wrote its text.
- **The originals in the Personal Agent storage.** The Durable Object storage is for rows, and its size limit is the limit of all data of the Owner.
- **Drop a file over a limit.** The Owner cannot tell a dropped file from a lost one.

## Known limits

- The quality of real extraction is not measured while paid Evals are paused ([#463](https://github.com/kacperborowieckb/billy/issues/463)).
- A Telegram `audio` file that the Owner recorded in another app is Untrusted Content. The Owner can send it as a voice message.
- A copy of the Extract that the model wrote into a Note with no file id is not found by the reference scan.

## Rollback

No stored format changes in this record. Each ticket of "Later steps" adds its own migration, binding, and rollback.

## Revisit if

- The Edge download of a large file makes the Telegram webhook time out. Then the Personal Agent downloads the file after the Event is in the Inbox.
- The Owner needs files over the limits. That waits for Helpers.
- The Owner asks Billy to make or change files. Versions and files that Billy makes need their own record.

## Later steps

The ticket split of [#653](https://github.com/kacperborowieckb/billy/issues/653) (Further Notes), in this order:

1. This decision record, and the terms in CONTEXT.md ([#654](https://github.com/kacperborowieckb/billy/issues/654)).
2. The File store, the R2 binding, and the storage manifest entry with Forget.
3. Telegram intake with the voice extractor.
4. The photo and PDF extractor with the trust rule.
5. The upload in the Mobile app.
6. The read tool and finding Files.
