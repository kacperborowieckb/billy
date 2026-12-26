import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ownerTurnOnlyReason } from "../src/approval/tool-gate.ts";
import { contactDetailMark } from "../src/contact-details/contact-detail-mask.ts";
import { contactDetailNames } from "../src/contact-details/contact-detail-names.ts";
import type { ContactDetailName } from "../src/contact-details/contact-detail-names.ts";
import { contactDetailsToolName } from "../src/contact-details/contact-details-tool-name.ts";
import {
  cutShortMessage,
  notInProfileMessage,
} from "../src/contact-details/contact-details-tool.ts";
import { ContactDetails } from "../src/contact-details/contact-details.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  fakeModel,
  fakeTelegram,
  instructionsAndContextOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const phone = "+48 555 010 203";

const newPhone = "+48 555 040 506";

const forwardedFromAna = {
  type: "user",
  sender_user: { first_name: "Ana" },
};

const knownDetails = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      ContactDetails.pipe(
        Effect.flatMap((details) => details.known(contactDetailNames)),
        Effect.map(({ known, missing }) => ({
          known: known.map(({ name, value }) => ({ name, value })),
          missing,
        }))
      )
    )
  );

const knownValues = async (ownerId: string) => {
  const { known } = await knownDetails(ownerId);
  return known;
};

const tracesOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      TurnTraces.pipe(Effect.flatMap((traces) => traces.readReplies))
    )
  );

const ownerSays = async (
  userId: number,
  text: string,
  forwardOrigin?: object
) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text,
      ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
    })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
};

const callsDetails = (input: Record<string, unknown>, say = "Done") =>
  scriptModel([{ callTool: contactDetailsToolName, input }, { say }]);

interface StatedDetail {
  readonly name: ContactDetailName;
  readonly value: string;
  readonly say?: string;
}

const setDetail = async (
  userId: number,
  { name, value, say = `I saved your ${name}` }: StatedDetail
) => {
  callsDetails({ action: "set", name, value }, say);
  await ownerSays(userId, `My ${name} is ${value}`);
};

const keepFact = async (ownerId: string, userId: number, fact: string) => {
  scriptModel([
    {
      callTool: updateProfileToolName,
      input: { action: "add", kind: "fact", text: fact },
    },
    { say: "Noted" },
  ]);
  await ownerSays(userId, fact);
  const [entry] = await rowsOf<{ entry_id: string }>(
    ownerId,
    "SELECT entry_id FROM profile_entries"
  );
  return entry?.entry_id ?? "";
};

const lastPrompt = () => fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];

const lastToolResult = () =>
  JSON.stringify(lastPrompt().filter(({ role }) => role === "tool"));

const undoItemIds = () =>
  [
    ...instructionsAndContextOf(lastPrompt()).matchAll(
      /^- (?<id>u\d+): .*contact details/gimu
    ),
  ].map(({ groups }) => groups?.["id"] ?? "");

const undoNewest = async (userId: number) => {
  await ownerSays(userId, "hello");
  const [itemId] = undoItemIds();
  expect(itemId).toBeDefined();
  scriptModel([
    { callTool: undoReceiptItemToolName, input: { itemId } },
    { say: "It is back" },
  ]);
  await ownerSays(userId, "undo that");
};

const storesThatHold = async (ownerId: string, pattern: RegExp) => {
  const texts = await everyStoreText(ownerId);
  return [
    ...new Set(
      texts
        .filter((text) => pattern.test(text))
        .map((text) => text.slice(0, text.indexOf(":")))
    ),
  ];
};

const marked = /555[\s-]?010[\s-]?203|555[\s-]?040[\s-]?506/u;

const logged: string[] = [];

beforeEach(() => {
  resetFakes();
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      logged.push(JSON.stringify(parts));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  resetFakes();
});

describe("Contact Details in the chat", () => {
  it("keeps the exact value from the words of the Owner and gives it back", async () => {
    const ownerId = await addOwner(9401);
    await setDetail(9401, { name: "phone", value: phone });

    expect(await knownDetails(ownerId)).toEqual({
      known: [{ name: "phone", value: phone }],
      missing: ["name", "email", "address"],
    });

    callsDetails({ action: "read" });
    await ownerSays(9401, "What is my phone number?");

    expect(lastToolResult()).toContain(phone);
  });

  it("changes and deletes a detail, and an undo in words brings the earlier value back", async () => {
    const ownerId = await addOwner(9402);
    await setDetail(9402, { name: "phone", value: phone });
    await setDetail(9402, { name: "phone", value: newPhone });
    expect(await knownValues(ownerId)).toEqual([
      { name: "phone", value: newPhone },
    ]);

    await undoNewest(9402);
    expect(await knownValues(ownerId)).toEqual([
      { name: "phone", value: phone },
    ]);

    callsDetails({ action: "delete", name: "phone" });
    await ownerSays(9402, "Delete my phone number");
    expect(await knownValues(ownerId)).toEqual([]);

    await undoNewest(9402);
    expect(await knownValues(ownerId)).toEqual([
      { name: "phone", value: phone },
    ]);
  });

  it("refuses a value from a forwarded message", async () => {
    const ownerId = await addOwner(9403);
    callsDetails({ action: "set", name: "phone", value: phone });
    await ownerSays(9403, `Your new phone is ${phone}`, forwardedFromAna);

    expect(lastToolResult()).toContain(ownerTurnOnlyReason);
    expect(await knownValues(ownerId)).toEqual([]);
  });

  it("refuses a value that the Owner did not write", async () => {
    const ownerId = await addOwner(9404);
    callsDetails({ action: "set", name: "phone", value: phone });
    await ownerSays(9404, "Save the phone number from that mail");

    expect(await knownValues(ownerId)).toEqual([]);
  });

  it.each([
    { userId: 9408, name: "phone", whole: phone, cut: "+48 555 010" },
    {
      userId: 9409,
      name: "email",
      whole: "zofia@example.test.pl",
      cut: "zofia@example.test",
    },
  ] as const)(
    "refuses a $name that the model cuts short, from the words and from a fact",
    async ({ userId, name, whole, cut }) => {
      const ownerId = await addOwner(userId);
      callsDetails({ action: "set", name, value: cut });
      await ownerSays(userId, `My ${name} is ${whole}`);
      expect(lastToolResult()).toContain(cutShortMessage(name));

      const profileEntryId = await keepFact(
        ownerId,
        userId,
        `Reach me at ${whole}`
      );
      callsDetails({ action: "set", name, value: cut, profileEntryId });
      await ownerSays(userId, "Use what you know for forms");
      expect(lastToolResult()).toContain(cutShortMessage(name));
      expect(await knownValues(ownerId)).toEqual([]);

      callsDetails({ action: "set", name, value: whole, profileEntryId });
      await ownerSays(userId, "Use what you know for forms");
      expect(await knownValues(ownerId)).toEqual([{ name, value: whole }]);
    }
  );

  it("takes a value from a fact of the Profile, and never from a wrong one", async () => {
    const ownerId = await addOwner(9405);
    const fact = "My mail is zofia@example.test";
    const profileEntryId = await keepFact(ownerId, 9405, fact);

    callsDetails({
      action: "set",
      name: "email",
      value: "anna@example.test",
      profileEntryId,
    });
    await ownerSays(9405, "Use my mail for forms");
    expect(lastToolResult()).toContain(notInProfileMessage);

    callsDetails({
      action: "set",
      name: "email",
      value: "zofia@example.test",
      profileEntryId,
    });
    await ownerSays(9405, "Use my mail for forms");
    expect(await knownValues(ownerId)).toEqual([
      { name: "email", value: "zofia@example.test" },
    ]);
  });
});

describe("a value of the Contact Details", () => {
  it("is in no Trace, Journal Entry, or log", async () => {
    const ownerId = await addOwner(9406);
    await setDetail(9406, {
      name: "phone",
      value: phone,
      say: `I saved ${phone}`,
    });
    callsDetails({ action: "read" }, `It is 555010203`);
    await ownerSays(9406, "What is my phone number?");
    await setDetail(9406, {
      name: "phone",
      value: newPhone,
      say: `I saved ${newPhone}`,
    });
    await ownerSays(9406, `Was it ${phone} before?`);

    const stores = await storesThatHold(ownerId, marked);
    expect(stores).toContain("contact_details");
    expect(stores).not.toContain("turn_traces");
    expect(stores).not.toContain("trace_request_parts");
    expect(stores).not.toContain("journal_entries");
    expect(JSON.stringify(await tracesOf(ownerId))).toContain(
      contactDetailMark
    );
    expect(logged.filter((line) => marked.test(line))).toEqual([]);
  });

  it("is in no store after a Forget, also the earlier value and the fact with it", async () => {
    const ownerId = await addOwner(9407);
    const fact = `Call me on ${phone} after 5`;
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: { action: "add", kind: "fact", text: fact },
      },
      { say: "Noted" },
    ]);
    await ownerSays(9407, fact);
    await setDetail(9407, { name: "phone", value: phone });
    await setDetail(9407, { name: "phone", value: newPhone });
    callsDetails({ action: "read" }, `It is ${newPhone}`);
    await ownerSays(9407, "What is my phone number?");
    await setDetail(9407, { name: "email", value: "zofia@example.test" });

    const sentBefore = fakeTelegram.sent.length;
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: {
          noteIds: [],
          profileEntryIds: [],
          contactDetailNames: ["phone"],
        },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 9407, text: "Forget my phone number for good" })
    );
    await waitForReplies(sentBefore + 2);
    const [approval] = await rowsOf<{
      pending_approval_id: string;
      channel_message_id: string;
      owner_summary: string;
    }>(
      ownerId,
      "SELECT pending_approval_id, channel_message_id, owner_summary FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
    );
    expect(approval?.owner_summary).toContain(
      "- 1 Contact Detail: your phone number, with every earlier value."
    );
    await tapApprove(9407, {
      pendingApprovalId: approval?.pending_approval_id ?? "",
      messageId: Number(approval?.channel_message_id),
    });
    await waitForReplies(sentBefore + 3);

    expect(await storesThatHold(ownerId, marked)).toEqual([]);
    expect(await knownValues(ownerId)).toEqual([
      { name: "email", value: "zofia@example.test" },
    ]);
  });
});
