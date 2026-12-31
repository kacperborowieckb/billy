# 0106: File is a Document kind for the photos, PDFs, and voice messages of the Owner

Status: accepted

Partly superseded: [0125](0125-own-accounts-together-and-the-web-after-private-text.md): in a run with `untrusted` File text, a `Read` call to an own account also runs with no tap after a read of another own account.

Partly superseded: [0148](0148-a-file-is-a-dated-copy-of-a-billy-page.md): a File can also come from Billy, as a dated copy of a Billy Page.

Partly superseded: [0178](0178-one-search-returns-notes-and-files-and-billy-can-send-an-original-back.md): the search of Notes also returns Files, as pointers with no text.

Date: 2026-12-08

Issue [#654](https://github.com/kacperborowieckb/billy/issues/654), spec [#653](https://github.com/kacperborowieckb/billy/issues/653), part of [#565](https://github.com/kacperborowieckb/billy/issues/565). The repository owner accepted the decisions of the spec on 2026-12-07. Terms follow [CONTEXT.md](../../CONTEXT.md).

This record has no code. Its rules are accepted but not true in code until the tickets below are built. Each ticket updates its [area doc](../areas/README.md) when its rules become true.

## Decision

### 1. File is a Document kind

- **The row.** A File is a row in the storage of the Personal Agent: Owner Id, file id, kind (`photo`, `pdf`, `voice`), media type, byte size, page count and duration when known, name, source Event, Channel, origin (`owner_sent` or `forwarded`), Trust Level, version (always 1 in this slice), and extract state.
- **The extract state** is `pending`, `done`, `too_large`, or `failed`.
- **Code writes each field.** The model creates no File and changes no field of one.

### 2. The original is in R2

- **One new R2 binding.** The key is `owners/{ownerId}/files/{fileId}/v{version}`.
- **Only the Personal Agent reads and writes the objects**, under its own Owner Id. The Edge downloads or receives the bytes, passes them to the Personal Agent, and keeps nothing.
- **No object without a row.** A File row exists before its object, so a failed or repeated intake leaves no object that Forget cannot find. A repeated delivery of one Channel message makes no second File.
- **A failed intake is not silent.** When the Personal Agent cannot keep a file, the Channel request fails, so that the Channel sends it again, or Billy says that it did not keep the file.

### 3. The extract

- **One text extract for each File, made at intake**, before the Turn that answers its Burst, and stored with the row. A later question reads the stored extract. Code does not extract a File again after the state is `done`.
- **The extractor interface** takes the blob and its media type and returns the text and the cost of the call. A new file type needs only a new extractor.
- **Voice** uses Workers AI Whisper.
- **Photo and PDF** use one model call with the file as input, a fixed instruction of code, and no tools. Its route must accept images and PDFs.
- **The model of a Turn gets text, never the file.** The Turn that answers a File gets its extract, or a Stub with the file id when the extract is long. Later Turns see a Stub and read the extract with the read tool, by file id. For a long extract the tool gives a Stub with the number of parts, and the model reads one bounded part by its number, so each passage can be read. The read tool also finds Files by name, date, kind, and extract text.
- **A failed extraction** sets `failed`, and Billy says that it could not read the file. An extraction that reaches the output limit of the model sets `too_large` and stores no part of the text.

### 4. Trust

| Input | Trust Level | Owner words |
| --- | --- | --- |
| Caption that the Owner wrote, with a file that is not forwarded | `owner` | Yes |
| Voice message that the Owner recorded, not forwarded: Telegram `voice`, or a voice memo of the app | `owner` | Yes, the transcript |
| Photo or PDF extract | `untrusted` | No |
| Audio that is not a recording of this kind, for example Telegram `audio` or an audio file of the app | `untrusted` | No |
| Each forwarded file, its caption included | `untrusted` | No |

- **An `owner` transcript enters the Burst as Owner text.** A caption does too. An `untrusted` extract never becomes part of the Owner text of an Event, so the value source, Auto-review, and the style writer never read it as words of the Owner.
- **`untrusted` File text is Untrusted Content.** Code puts the marker on each read of it, so the run that reads it is `untrusted`. The File gets no Source Connection. Its name is outside text too when the Owner did not write it.
- **A run that got `untrusted` File text changes nothing without a tap.** Each call that is not `Read` or `Blocked` and has a deciding value waits for the Owner, also an `Undoable` one, and also when each value is `OwnerWords`. A Side Session makes it a Proposal. A Grant covers no call of such a run. A call with no deciding value, which stores nothing that the model chose, follows the normal rules. The refusals of the gate come first: for example, a Standing Instruction with text that the Owner words do not hold is still denied.
- **Nothing leaves without a tap.** In such a run, no destination counts as a Source Connection, also one that was a source before. So a call that sends data outside, a `Read` or a web search included, asks the Owner or is denied, unless it sends only Bounded values.
- **No exception for Owner words**, because a Bounded value counts as `OwnerWords` in each Turn that has Owner words. With such an exception, a line in a PDF could set the message budget to zero when the caption only asks for a summary.
- **The rule is for the run that gets the text**: in its input, in a tool result, or through the Pending Approval that such a run made. A later run that only has the Stub in its history follows the normal rules.
- **The rule is general.** It reads one fact of the run, not a tool name ([0103](0103-no-tool-exceptions-in-the-gate.md)).

### 5. Limits

- At most 20 MB, 30 PDF pages, and 10 minutes of voice. Code checks each limit before the extraction.
- **Over the page or duration limit**, Billy keeps the File, sets `too_large`, and says that it cannot read a file that long yet. For a PDF, [0108](0108-background-job.md) changes this text: a Background Job reads it by page range.
- **Over 20 MB**, code keeps no File, because the Telegram Bot API does not give a bot such a file. Both Channels follow the same rule. Billy says that the file is too large to take.
- Long jobs wait for the Helper.

### 6. Cost

- **One Model Task, `file_extract`.** Each extraction call that the provider bills writes a Usage row of this task, also when it fails.
- **Cost units.** A photo or PDF extraction counts model tokens at the prices of its route ([0084](0084-model-call-cost-and-cost-budgets.md)). A voice transcription counts audio duration at a price per audio minute of Workers AI that the configuration holds. Code computes the cost, so the row has a cost and no tokens.
- **A check before each extraction** of both windows of the Owner Cost Limit. At a reached window, code does not extract, keeps the File with `pending`, and says so with the window and the reset time. The limit is soft by at most the cost of one extraction.
- **This slice has no automatic extraction of a `pending` File.** The fixed text asks the Owner to send the file again after the reset.

### 7. Forget and export

- **A manifest entry kind for an R2 prefix**, with the scope key prefix, its content, the treatment `delete`, and the export `objects`: the originals leave under their keys, next to their rows. The manifest test fails for an R2 binding or prefix with no entry.
- **A Forget Plan can pick Files**, by file id. The preview names them.
- **The R2 delete is the first `ForgetStep`**: idempotent, a row of `forget_runs`, retried by the alarm until each version of the File is gone. The Tombstone lists an open step and the ids of the forgotten Files.
- **The local transaction** deletes the row with its extract, deletes the Display transcript reference, and redacts the Turns that hold the file id, the source Turn and its transcript included.
- **Derived records.** Code records, for each Turn that gets the text of a File, the file id, also on each Note, Schedule, Tracker entry, and Proactive Message that the Turn writes. The id follows the copy: a Turn that gets the text of a record with a file id records that id in the same way. The reference scan of a Forget of the File finds them, so it also finds a later message that quotes the extract through a Note.
- **A File can always be forgotten.** The 200 Turn cap of a Forget Plan does not refuse a plan that picks one File and nothing else, because the Owner cannot pick a narrower scope. The preview shows the count of Turns. The preview lists what it deletes. A copy with no id stays, as in 0089.
- **Stays:** the file in the Telegram chat, and the logs of Workers AI, AI Gateway, and the model provider.

### 8. Channels

- **Telegram** reads `photo`, `document` (PDF), `voice`, `audio`, and `caption`. The Edge downloads the file with the Bot API, only for a known Owner.
- **The mobile app** uploads an attachment through an authenticated request of its Device, with a client message id, so a resend makes one File. The Display transcript holds a reference to the File, not the bytes. The mocked attachments are removed.
- **A file that this slice does not take** gets a plain answer, not silence.

### 9. Not in this slice

Files that Billy makes, changes and versions of a file, search by meaning, long jobs, other file types, files from Connections, and Forget-me for the account. The details file of an Approval stays text in a row. It is not a File.

## What this changes in earlier records

- [0004](0004-owners-and-channels.md): no rule changes. This is the first use of its R2 prefix `owners/{ownerId}/`.
- [0089](0089-forget-contract-and-storage-manifest.md): adds the R2 prefix entry kind and the export `objects`, an exception to the 200 Turn cap for one File, File ids in a Forget Plan, the derived records, and the first step outside the Personal Agent. All its other rules stay.
- [0090](0090-owner-cost-limit.md): adds a check before each extraction, which is not a model Turn. The two windows and the defaults stay.
- [0092](0092-mobile-channel.md): a message from a paired Device is no longer always `owner`, because a photo, a PDF, and an audio file are `untrusted`. It adds the upload next to the WebSocket and makes "Files go to R2" concrete.
- [0104](0104-grants.md) and [0105](0105-auto-review-has-two-jobs.md): supersedes in part. A Grant, and so the Grant text job, covers no call of a run that got `untrusted` File text. All their other rules stay.
- [0102](0102-gate-decides-by-value-source.md): supersedes in part its decision 1 and "No other rule does". The gate also reads whether the run got `untrusted` File text, as in section 4. All its other rules stay.

## Why

- **One kind of Document and not a store of attachments.** The Owner asks about a lease days later, forgets it, and exports it. These are the rules of a Document.
- **Extract once.** A later question then costs a text read, and the model never gets the bytes again.
- **A photo or PDF is untrusted** because other people wrote its text. A recording that the Owner made is the Owner speaking.
- **A tap for changes from File text.** A file is long text of another person that the Owner often does not read first. The rule of an `Undoable` change with a Receipt would let one hidden line in a PDF cancel all reminders. The spec asks that no change runs without a tap. The rule holds only for the run that gets the text, so one file does not make the rest of the chat slow, which was the reason of 0102.
- **The caption still works.** "remind me 30 days before the notice date" on a sent lease sets the Reminder with one tap.

## Rejected options

- **Give the raw file to the model of each Turn.** It costs tokens in each Turn and puts outside bytes into a run with tools.
- **Keep the bytes in the Durable Object.** A value is limited to 2 MB.
- **A Channel file link instead of R2.** A Telegram link expires, and the app has none.
- **The normal gate rules for File text.** `Undoable` changes would run from text of the file with no tap.
- **A tap for each change in each `untrusted` run again.** 0102 removed it for good reasons.
- **Keep a row for a file over 20 MB with no bytes.** A File with no original is not what "keep" promises.

## Ticket split

1. This record ([#654](https://github.com/kacperborowieckb/billy/issues/654)).
2. File store, R2, and the manifest with Forget ([#657](https://github.com/kacperborowieckb/billy/issues/657)).
3. Telegram intake with the voice extractor ([#658](https://github.com/kacperborowieckb/billy/issues/658)).
4. Photo and PDF extractor with the trust of photos and PDFs ([#659](https://github.com/kacperborowieckb/billy/issues/659)).
5. Mobile app upload ([#661](https://github.com/kacperborowieckb/billy/issues/661)).
6. The read tool and finding Files ([#660](https://github.com/kacperborowieckb/billy/issues/660)).

**The gate rules of section 4 ship with step 3**, the first ticket that gives `untrusted` File text to a model (forwarded voice and audio). No `untrusted` File text reaches a model before they are in code.

## Known limits

- A transcription error in an `owner` voice message counts as words of the Owner.
- A recording of another person that Telegram gives with no forward mark, for example a forward with the sender name removed, counts as a recording of the Owner. A forwarded text has the same limit today.
- Model text from an earlier run that read a File stays in the history, and can steer a later `Undoable` change, as a forwarded message can today.
- Real model extraction quality is not measured while Evals are paused ([#463](https://github.com/kacperborowieckb/billy/issues/463)).

## Rollback

This record changes no stored format. The tickets add an R2 bucket, a table, a Model Task, and manifest entries, and each states its own rollback.

## Revisit if

- Owners often send files over a limit, which the Helper can then take.
- Owners find the taps after a file too many, and a test shows a narrower rule that keeps injected text out.
- A Channel can give a file over 20 MB.
