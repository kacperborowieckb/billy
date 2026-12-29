# Contracts verification

Run `pnpm --filter @repo/contracts verify`. It runs `tsc` (types) and the tests in `packages/contracts/test` with `node --test`. The tests use the public exports and check:

- A pairing link holds the Instance URL and the code, and reads back to the same values. A link with a bad code, an Instance URL with a path, another scheme, or a bare code reads as nothing.
- A pair request needs a valid code and a device name of 1 to 64 characters. A pair answer is a paired Device or a known refusal.
- The device authorization holds the Device id and the device secret and reads back. A header with only a secret, a short secret, or another scheme reads as nothing.
- An `http` Instance URL is valid only for this machine, a private network address, or a `.local` name. A public `http` origin and a link with a bad percent escape read as nothing.
- Each Instance URL that the schema accepts is the same text as the origin that the URL parser of Node gives. The test tries uppercase hosts, a leading zero in the port, default ports, and a port above 65535; the schema refuses each of them.
- The socket URL uses `wss` for an `https` Instance and `ws` for an `http` one.
- Socket frames go to text and back, and a text that is not a known frame reads as nothing.
- `test/transcript.test.ts` checks the transcript contract:
  - A client message id is a UUID v7 that starts with its time, and an id of another version is refused.
  - A `SendText` frame needs a text of 1 to 4096 characters that is not only white space, and can name the message that it replies to with an id of 1 to 64 characters.
  - A read frame needs a whole cursor of 1 or more.
  - A `Page` frame carries items of each kind (with a reply quote, a reply with no quote, and a document) and refuses an unknown Channel.
  - The upload contract (`upload.ts`) has no own test; the agent and app tests encode and decode it.
  - A `ReadDocument` frame names an item id, and the server answers `Document` with the file name and the text, or `NoDocument`.
  - A `Typing` frame carries an optional cursor of 1 or more.
  - The Approval items (`BillyApprovals`, `ApprovalsEdited`) and the press frames (`PressApproval`, `ShowApprovalDetails`, `PressStored`, `PressAnswered`) read back; a press needs a UUID v7 press id and a known answer, and a Choice of 0 or more.

- `test/owner-proof.test.ts` checks the Owner proof contract:
  - An edge path is a path on the Instance origin: a path that starts with `//`, a full URL, a relative path, a fragment, a backslash, or a space is refused.
  - The page URL adds the token to the query of the edge path, with `?` or `&`.
- The live view contract (`live-view.ts`) has no own test. `test/live-view.test.ts` of the agent proves its requests, answers, and refusals through the real Edge, and the test of the same name in `packages/billy-page` proves that the page reads them ([The live view](agent.md#the-live-view)).
- `test/word-search.test.ts` checks the word search: it keeps the names with the most of the words, in their order, with no regard to accents. A word finds a longer word that starts with it, and a search with no word keeps all names.

The tests need no network and no credentials. The agent tests (`test/device-pairing.test.ts` and `test/display-transcript.test.ts`) prove the same contract through the real Edge.
