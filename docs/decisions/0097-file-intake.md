# 0097: A File is a Document kind with its original in R2 and one Extract made at intake

Status: accepted

Date: 2026-12-07

Spec [#653](https://github.com/kacperborowieckb/billy/issues/653), ticket [#654](https://github.com/kacperborowieckb/billy/issues/654), part of [#565](https://github.com/kacperborowieckb/billy/issues/565) (Phase 2: File). The repository owner accepted the decisions of the spec on 2026-12-07.

This record has no code. It fixes the design of the first slice of File. A File is a photo, a PDF, or a voice message that the Owner sends on Telegram or in the app. The tickets in "Later steps" build it. Until a step is built, its rules are accepted but not true in code. Each step updates its [area doc](../areas/README.md) when its rules become true.

## What this record changes in other records

All other rules of the named records stay in force.

- [0004](0004-owners-and-channels.md): nothing changes. This record is the first user of the R2 prefix `owners/{ownerId}/`, and it fixes the path of a File under it (see 2). Forget-me for an Owner still deletes the whole prefix, so it covers each File.
- [0089](0089-forget-contract-and-storage-manifest.md):
  - Section 1 gets a new entry kind, the R2 prefix, with its own Forget step and its export path (see 6). The test of section 1 reads R2 prefixes, not only R2 bindings.
  - Section 2 gets its first store outside the Personal Agent. The delete of the R2 objects is the idempotent step through `forget_runs` and the alarm that section 2 describes.
  - Section 4: `forget_preview` can also pick File ids. The expansion adds the Notes whose source is a forgotten File.
  - Section 6, "A Forget removes only what the Personal Agent stores", becomes: a Forget removes what the Personal Agent stores and the R2 originals of the Files that it forgets. The list of what a Forget does not remove stays.
- [0090](0090-owner-cost-limit.md):
  - The check of the Owner Cost Limit runs at one more point: before each extraction, also outside a Turn (see 5).
  - At the limit, a File stays with the extract state `pending`, and code tells the Owner. Before this record, every check was at the start of a Turn.
- [0092](0092-mobile-channel.md):
  - "Version 1 has no forward or share input" stays true. A file from the app is an Owner upload, never a forward.
  - "Files go to R2, with a reference in the Display transcript" becomes the rule of this record: a Display transcript item holds the File id, its kind, and its name, never the bytes.
  - The app gets an upload path for attachments (see 7), and the mocked attachments of the app go.
- The gate rules of [Approvals and trust](../areas/approvals-and-trust.md): a run that read the Extract of a photo or a PDF gets a stricter rule than other `untrusted` runs (see 4). The ticket of the photo and PDF extractor moves it into the area doc.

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
- The original never goes to the model of a Turn. The model of a Turn reads the Extract.

### 2. The original is in R2

- One new R2 binding holds the originals of all Owners.
- The key of an original is `owners/{ownerId}/files/{fileId}/v{version}`. A later version of a File gets a new key and leaves the old one.
- The Personal Agent writes the original to R2 before it records the Event. A Channel retry of the same message writes the same key again, so the write is idempotent.

### 3. The Extract

- **One Extract for each File, made at intake.** Code makes it once, before the Turn that answers the message builds its request. A later Turn reads the stored Extract of a `done` File and makes no new extraction.
- **The extractor interface.** An extractor takes the original and its media type. It gives the text and the cost that it used, or a failure. A new file type needs only a new extractor.
- **Voice.** Workers AI Whisper writes the transcript.
- **Photo and PDF.** One model call with no tools gets the file as input. It writes the text of the file and a short description of what it shows. It is its own Model Task, `file_extract`, on a route of the Model Route table whose model reads images and PDFs. Code stores its output with the Untrusted Content marker.
- **What the model of a Turn gets.** The Turn input holds a line for each File of the Burst: the file id, the kind, the name, and the Extract. A long Extract becomes a Stub with the file id and its length.
- **The read tool.** One `read` tool returns the Extract of a File by id, in parts when it is long. The same tool finds Files by name, date, kind, and Extract text, with keyword search like Notes. A result with a photo or a PDF Extract is Untrusted Content.
- **A failure.** When an extractor fails, the File keeps the state `failed`, and code tells the Owner that it cannot read the file now.
- **A File with no Extract.** A File stays `pending` or `failed` until the Owner asks about it again. Then a read of that File by id runs the one extraction of the File, after the check of 5. A search never runs an extraction. So a File gets at most one Extract that succeeds, and a File that is stopped at the Owner Cost Limit is not lost.

### 4. The trust rule for attachments

- **A photo or a PDF.** Its Extract is Untrusted Content, because other people wrote its text. The Turn that reads it is `untrusted`, as for any input with Untrusted Content. The File gets no Source Connection, like a forwarded message.
- **A run that read a photo or a PDF Extract.** The rule applies when the Turn input or a tool result of the run holds the Extract of a photo or a PDF.
  - Each `change` call that the gate does not deny becomes a Pending Approval. A run that cannot ask the Owner, for example a Side Session, makes the call a Proposal.
  - A denial stays a denial, for example a `blocked` call or a call with an Operator secret.
  - An `undoable_local` call does not run with no tap. Auto-review cannot allow a call. The gate gives the run no Owner words. No Tracker entry of the run is `confirmed`.
  - Reason: this is stricter than the rule of other `untrusted` runs ([Approvals and trust](../areas/approvals-and-trust.md)). A document can hold an exact instruction, for example "delete all my reminders". Under the other rule, an undoable local change such as `cancel_schedule` would run before the Owner sees it.
- **The caption.** The text that the Owner writes with a file is an Owner message, as a text message is today. It says what the Owner wants. So "remind me 30 days before the notice date" with a lease makes Billy offer that Reminder, and the Owner taps once. An instruction inside the lease cannot make a change without the Owner's tap.
- **A voice message that the Owner recorded.** A Telegram `voice` message that is not forwarded is the Owner's own words. A voice memo that the Owner records in the app is the Owner's own words too. Code puts the transcript into the Burst as Owner text, with the Trust Level `owner`.
- **A forwarded file of any kind** is Untrusted Content, as a forwarded message is today.
- **A Telegram `audio` file** is a file that the Owner did not record in the chat. It is Untrusted Content. Whisper writes its transcript, and its kind is `voice`.

### 5. Limits and cost

- **Limits.** At most 20 MB (the download limit of the Telegram Bot API), 30 PDF pages, and 10 minutes of voice. Above a limit, code keeps the File and sets the state `too_large`. It keeps the original when the Channel can give it. Code tells the Owner that it cannot read a file that long yet. Long jobs wait for Helpers.
- **Over 20 MB on Telegram.** The Bot API cannot download a file over 20 MB. Code keeps the File row with the name, the kind, the media type, and the byte size from Telegram, and no original in R2. The state is `too_large`.
- **Over 20 MB in the app.** The app uploads the file, and code keeps the original with the state `too_large`. The upload limit is the request body limit of Cloudflare (100 MB on the Free and Pro plans). Above that limit, the app sends only the name, the kind, the media type, and the byte size. Code keeps a File row with no original in R2, as for Telegram, with the state `too_large`.
- A File over 30 pages or 10 minutes keeps its original.
- **A file of another type.** Code stores nothing, and tells the Owner that it reads only photos, PDFs, and voice messages now. Nothing is dropped with no answer.
- **Usage.** Each extraction writes a Usage row with its Model Task and its cost:
  - `file_extract`: the tokens and the cost of [0084](0084-model-call-cost-and-cost-budgets.md).
  - `voice_transcription`: the seconds of audio and the Workers AI units (Neurons) of the call. Code computes the cost in USD from the Neurons and the price for each 1,000 Neurons. Workers AI meters Whisper by the minute of audio, so code computes the Neurons from the seconds when the response does not report them. The Whisper model and its price are in one value, as a model and its prices are in a route.
- **The Owner Cost Limit.** Code checks both windows of [0090](0090-owner-cost-limit.md) before each extraction. At the limit, the extraction does not run: the File stays `pending`, and code tells the Owner.

### 6. Forget and export

- **The manifest.** The File table has a manifest entry with the treatment `delete`. The R2 prefix `owners/{ownerId}/files/` has an entry of the new kind, R2 prefix. The entry has its Forget step and the export `objects` (the originals with their rows).
- **Forget of picked items.** `forget_preview` can pick a File. The Forget Plan then deletes:
  - the R2 objects of the File, through a step in `forget_runs` that the alarm retries until it is done;
  - the File row and its Extract;
  - the Display transcript reference, which becomes a Stub, and the paired app clears it from its cache;
  - the Notes whose source is the File. The preview lists them.
- **Copies of the Extract carry the file id.** A Note that a run writes after it read an Extract keeps the file id in its source. A Side Session that read an Extract records the file id in its Trace, in its Write-back, and in the Proactive Message that it sends. The Turn rows that hold an Extract hold its file id.
- **The file id goes with each copy of a copy.** A request can hold a row, a Note, or a Write-back that carries a file id. Then the run writes that file id into each Note, Write-back, Proactive Message, and Trace that it makes. So a quote of a quote carries the file id too.
- **The reference scan.** The file id is a UUID. So the scan of [0089](0089-forget-contract-and-storage-manifest.md) finds, by the file id, the Conversation rows, Traces, Notes, and Proactive Messages that quote the Extract. The scan cannot find a copy with no file id, for example a paraphrase in a later message. 0089 section 6 says the same.
- **Where a Forget of a File starts.** Code refuses `forget_preview` in an `untrusted` run ([0091](0091-forget-preview-stays-in-the-tool-set.md)). So a caption "forget this" with a photo or a PDF starts no Forget. The Owner asks again in a later Owner message Turn, as after a forwarded message.
- **Forget-me** for the account is out of scope. It is not built.

### 7. Channels

- **Telegram.** The update schema reads `photo`, `document`, `voice`, `audio`, and `caption`. A `document` is a PDF, or a photo that the Owner sent as a file. Code reads its kind from its media type. The Edge downloads the file through the Bot API and passes it to the Personal Agent with the Event. The Edge keeps no copy.
- **The app.** The app sends the bytes of an attachment in an upload to the Edge, with its device secret. The Edge passes them to the Personal Agent, which stores the File and returns its id. The Owner message frame then names the File ids. The upload and the frame are part of the protocol in `packages/contracts`. A resend of an upload with the same client id stores nothing new.
- **Channel parity.** The Channel contract suite proves the same intake for both Channels.

## Out of scope

- Files that Billy makes (reports and PDFs).
- Changes to a File, and its versions.
- Search by meaning.
- Helpers, and long jobs over the limits.
- Other file types (Word, spreadsheets, video).
- Files from Connections, for example Gmail attachments.
- Push of files to the Owner beyond what exists.
- Forget-me for the account.

The Approval details of an Approval ([#612](https://github.com/kacperborowieckb/billy/issues/612)) stay text in a row. They are not a File.

## Why

- **The original and one Extract.** The original lets a later extractor read the file again. One Extract at intake gives each later Turn the same text at no new cost, and a question days later needs no new model call.
- **Text, not the raw file, for the model of a Turn.** The trust rules, Stubs, search, and Forget of today all work on text. A raw file in each request would cost more on each call and would need its own rules.
- **Photo and PDF are Untrusted Content.** Other people wrote the text of a lease or a receipt. If it became an Owner instruction, a document could change the Owner's data or send something.
- **A recorded voice message is the Owner's words.** The Owner said it, in place of typing it. A forwarded voice message is someone else's voice.
- **R2 for the originals.** A file of 20 MB is too large for the Durable Object storage of the Owner. R2 is the store that [0004](0004-owners-and-channels.md) planned, under the prefix of the Owner.
- **A check before each extraction.** An extraction is a model call or a Workers AI call outside the model loop. The check at the start of a Turn does not cover it.

## Rejected options

- **The raw file in the request of each Turn.** It costs more on each call. The rules for Untrusted Content, Stubs, and Forget would need a second form.
- **No original, only the Extract.** A better extractor could never read the file again, and the Owner could not get the file back.
- **A caption that is untrusted with its file.** Billy could then not tell what the Owner asked for from what the document says.
- **The rule of other `untrusted` runs for a document.** An undoable local change, or a call that Auto-review allows, could run an instruction from a document before the Owner sees it.
- **A photo or a PDF from the Owner as `owner`.** The Owner sent it, but other people wrote its text.
- **The originals in the Personal Agent storage.** The Durable Object storage is for rows. Its size limit is the limit of all data of the Owner.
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
