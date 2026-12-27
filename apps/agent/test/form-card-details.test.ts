import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { contactDetailsToolName } from "../src/contact-details/contact-details-tool-name.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { completeFormDetailsToolName } from "../src/form-send/form-tool-names.ts";
import { fakeJobModel, resetJobModel } from "./fake-job-model.ts";
import { fakeOwnerBrowser } from "./fake-owner-browser.ts";
import { resetFakes, scriptModel } from "./fakes.ts";
import { everyStoreText, tapApprove } from "./forget-test-agent.ts";
import {
  bookingCard,
  cardNumber,
  endQuietly,
  keepWorking,
  offerForm,
  ownerDetails,
  prepareBooking,
  receivedForms,
  rowsOf,
  sentTexts,
  shownCards,
  startFormJob,
  step,
  tap,
  waitFor,
  waitForJobEnd,
  waitForText,
  write,
} from "./form-card-flow.ts";

const marked = /Testowy|600[\s-]?100[\s-]?200|jan@example/u;

const logged: string[] = [];

beforeEach(() => {
  resetFakes();
  resetJobModel();
  fakeOwnerBrowser.reset();
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      logged.push(JSON.stringify(parts));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const storesThatHold = async (ownerId: string) => {
  const texts = await everyStoreText(ownerId);
  return [
    ...new Set(
      texts
        .filter((text) => marked.test(text))
        .map((text) => text.slice(0, text.indexOf(":")))
    ),
  ].toSorted();
};

const { phone: _phone, ...detailsWithoutPhone } = ownerDetails;

const completeWith = (fromProfile: readonly object[]) =>
  step(completeFormDetailsToolName, { form: 1, fromProfile });

const profileEntryId = "5b0c1f0e-6f0e-4a53-9d0c-0f6a5f1c9812";

describe("The Contact Details of a Form Card", { timeout: 60_000 }, () => {
  it("asks one time for a missing detail, and offers the form when the Owner gives it", async () => {
    const complete = completeWith([]);
    const ownerId = await startFormJob(
      9812,
      [
        ...prepareBooking(),
        offerForm(1),
        complete,
        complete,
        keepWorking,
        offerForm(1),
        keepWorking,
        endQuietly(1),
      ],
      { details: detailsWithoutPhone }
    );
    const question =
      "To send the form to booking.test, I need your phone number.";
    await waitForText(question);
    expect(shownCards()).toEqual([]);

    scriptModel([
      {
        callTool: contactDetailsToolName,
        input: { action: "set", name: "phone", value: "+48 600 100 200" },
      },
      { say: "I use it." },
    ]);
    await write(9812, "My phone number is +48 600 100 200");

    const card = await cardNumber(1);
    expect(card.text).toBe(bookingCard());
    expect(sentTexts().filter((text) => text === question)).toHaveLength(1);
    await tap(9812, card);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()).toHaveLength(1);
  });

  it("uses a detail that only the Profile holds, and asks nothing", async () => {
    const ownerId = await startFormJob(
      9821,
      [
        ...prepareBooking(),
        completeWith([
          { name: "phone", value: "+48 600 100 200", profileEntryId },
        ]),
        offerForm(1),
        keepWorking,
        endQuietly(1),
      ],
      {
        details: detailsWithoutPhone,
        prepare: (id) =>
          rowsOf(
            id,
            `INSERT INTO profile_entries (entry_id, owner_id, kind, text, source_event_id, added_at) VALUES ('${profileEntryId}', '${id}', 'fact', 'Call me on +48 600 100 200 after 5', 'event', '2026-12-01T00:00:00.000Z')`
          ),
      }
    );
    const card = await cardNumber(1);
    expect(card.text).toBe(bookingCard());
    expect(sentTexts().join("\n")).not.toContain("I need your");
    await tap(9821, card);
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(receivedForms()[0]?.values["phone"]).toBe("+48 600 100 200");
  });

  it("keeps the values out of Traces, Journal Entries, and the requests of the browser model", async () => {
    const ownerId = await startFormJob(9818, [
      ...prepareBooking(),
      offerForm(1),
      keepWorking,
      endQuietly(1),
    ]);
    await tap(9818, await cardNumber(1));
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    expect(await storesThatHold(ownerId)).toEqual([
      "contact_details",
      "display_transcript_items",
      "pending_approvals",
    ]);
    expect(logged.filter((line) => marked.test(line))).toEqual([]);
    const browserPrompts = JSON.stringify(
      fakeJobModel.doGenerateCalls
        .filter(({ tools }) =>
          (tools ?? []).some(({ name }) => name === "prepare_form")
        )
        .map(({ prompt }) => prompt)
    );
    expect(browserPrompts).not.toMatch(marked);
    expect(
      await rowsOf(
        ownerId,
        "SELECT record FROM journal_entries WHERE kind = 'FormSendEnded'"
      )
    ).toEqual([{ record: expect.stringContaining('"outcome":"confirmed"') }]);
  });

  it("is in no store after a Forget of each detail", async () => {
    const ownerId = await startFormJob(9822, [
      ...prepareBooking(),
      offerForm(1),
      keepWorking,
      endQuietly(1),
    ]);
    await tap(9822, await cardNumber(1));
    await waitForText("confirmed it");
    await waitForJobEnd(ownerId);
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: {
          noteIds: [],
          profileEntryIds: [],
          contactDetailNames: ["name", "email", "phone"],
        },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await write(9822, "Forget my contact details for good");
    const [plan] = await waitFor(async () => {
      const plans = await rowsOf(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
      );
      expect(plans).toHaveLength(1);
      return plans;
    });
    await tapApprove(9822, {
      pendingApprovalId: String(plan?.["pending_approval_id"]),
      messageId: Number(plan?.["channel_message_id"]),
    });
    await waitFor(async () =>
      expect(await storesThatHold(ownerId)).toEqual([])
    );
  });
});
