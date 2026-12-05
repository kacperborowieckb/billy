import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attachmentsNotSupportedText,
  withMockedAttachments,
} from "../src/chat/mocked-attachments.ts";

const message = (id) => ({ kind: "message", id, sender: "you", text: id });

const photo = { kind: "photo", uri: "file:///photo.jpg", width: 4, height: 3 };

test("a mocked attachment shows after the message that was newest when it was attached", () => {
  const entries = withMockedAttachments(
    [message("first"), message("second")],
    [{ attachment: photo, afterEntryId: "first" }]
  );
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["first", "mocked-attachment-0", "mocked-attachment-answer-0", "second"]
  );
  assert.equal(entries[1].attachment, photo);
  assert.equal(entries[2].sender, "billy");
  assert.equal(entries[2].text, attachmentsNotSupportedText);
});

test("a mocked attachment with no shown anchor shows at the end", () => {
  const entries = withMockedAttachments(
    [message("first")],
    [
      { attachment: photo, afterEntryId: undefined },
      { attachment: photo, afterEntryId: "not-loaded" },
    ]
  );
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [
      "first",
      "mocked-attachment-0",
      "mocked-attachment-answer-0",
      "mocked-attachment-1",
      "mocked-attachment-answer-1",
    ]
  );
});
