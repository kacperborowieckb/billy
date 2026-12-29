import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import {
  answerCalendarTool,
  fakeCalendarPrimaryId,
} from "../control/mcp-flow/fake-calendar.ts";
import { grantsToolName } from "../src/approval/grants-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { rowsOf } from "./forget-test-agent.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  ownerWithConnection,
  pressApprove,
  say,
  toolOutputOf,
} from "./mcp-approval-flow.ts";
import type { ApprovalRow } from "./mcp-approval-flow.ts";
import { keepUntrustedNote, readUntrustedNote } from "./untrusted-note.ts";

const calendar = calendarCatalogEntry.catalogId;

const yogaWords =
  "always let Billy add Yoga to Personal on Tuesdays from 17:00 to 21:00";

const askForGrant = (bounds: Record<string, unknown>) => ({
  callTool: grantsToolName,
  input: { op: "ask", connection: calendar, tool: "create_event", bounds },
});

const yogaBounds = {
  calendarId: { name: "Personal" },
  startTime: { days: ["Tue"], from: "17:00", to: "21:00" },
  summary: { values: ["Yoga"] },
};

const yogaEvent = (startTime: string, endTime: string) =>
  mcpCallOf(calendar, "create_event", {
    calendarId: fakeCalendarPrimaryId,
    summary: "Yoga",
    startTime,
    endTime,
  });

const yogaLine =
  "Allow without asking: Google Calendar create_event for calendar Personal, Tue 17:00-21:00, title Yoga, no guests";

const outboxOf = (ownerId: string) =>
  rowsOf(ownerId, "SELECT send_id FROM outbox_sends");

const lastText = () => fakeTelegram.sent.at(-1)?.body.text ?? "";

const allTexts = () =>
  fakeTelegram.sent.map(({ body }) => body.text ?? "").join("\n");

const answered = async (userId: number, text: string, reply: string) => {
  await say(userId, text, fakeTelegram.sent.length);
  await vi.waitFor(() => expect(allTexts()).toContain(reply), {
    timeout: 10_000,
  });
};

const usesOfOnlyGrant = async (ownerId: string) => {
  const { grants } = await grantRowsOf(ownerId);
  return grants[0]?.uses;
};

const liveGrantsOf = async (ownerId: string) => {
  const { grants } = await grantRowsOf(ownerId);
  return grants;
};

const grantRowsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => ({
    grants: state.storage.sql
      .exec<{ id: string; kind: string; target: string; uses: number }>(
        "SELECT created_from AS id, kind, target, uses FROM grants WHERE revoked_at IS NULL"
      )
      .toArray(),
    stored: state.storage.sql
      .exec<{ record: string }>(
        "SELECT record FROM journal_entries WHERE kind = 'GrantStored'"
      )
      .toArray()
      .map(({ record }) => JSON.parse(record) as Record<string, unknown>),
  }));

const pendingOf = async (ownerId: string) => {
  const approvals = await approvalsOf(ownerId);
  return approvals.filter(({ state }) => state === "pending");
};

const calendarOwner = async (userId: number) => {
  const ownerId = await ownerWithConnection(userId, calendar);
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Time zone set." },
  ]);
  await answered(userId, "my time zone is Europe/Warsaw", "Time zone set.");
  return ownerId;
};

const askedYogaGrant = async (userId: number) => {
  const ownerId = await calendarOwner(userId);
  scriptModel([askForGrant(yogaBounds), { say: "Tap to allow it." }]);
  await answered(userId, yogaWords, "Tap to allow it.");
  const [card] = await vi.waitFor(async () => {
    const pending = await pendingOf(ownerId);
    expect(pending).toHaveLength(1);
    return pending;
  });
  return { ownerId, card: card as ApprovalRow };
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeCalendarTools);
  fakeMcpServer.answerWith(answerCalendarTool);
});

describe("a wider Grant from the Owner's words", { timeout: 60_000 }, () => {
  it("shows a card with the bounds in plain words, and the tap stores the Grant", async () => {
    const userId = 910_001;
    const { ownerId, card } = await askedYogaGrant(userId);

    expect(card.summary).toBe(yogaLine);
    expect(allTexts()).toContain(yogaLine);
    expect(
      fakeMcpServer.calls.filter(({ tool }) => tool === "list_calendars")
    ).not.toHaveLength(0);
    expect(await liveGrantsOf(ownerId)).toEqual([]);

    scriptModel([{ say: "It is allowed now." }]);
    await pressApprove(userId, card);
    await vi.waitFor(
      async () => expect(await liveGrantsOf(ownerId)).toHaveLength(1),
      { timeout: 10_000 }
    );

    const { grants, stored } = await grantRowsOf(ownerId);
    expect(grants).toEqual([
      {
        id: card.pending_approval_id,
        kind: `${calendar}/create_event`,
        target: "calendar Personal, Tue 17:00-21:00, title Yoga, no guests",
        uses: 0,
      },
    ]);
    expect(stored).toEqual([
      expect.objectContaining({
        _tag: "GrantStored",
        pendingApprovalId: card.pending_approval_id,
        catalogId: calendar,
        tool: "create_event",
      }),
    ]);

    scriptModel([
      { callTool: grantsToolName, input: { op: "list" } },
      { say: "Here it is." },
    ]);
    await answered(
      userId,
      "what can you do without asking me?",
      "Allowed without asking:"
    );
    expect(lastText()).toContain(
      "calendar Personal, Tue 17:00-21:00, title Yoga, no guests"
    );
  });

  it("asks in a Turn that read text from outside too, and stores no Grant before the tap", async () => {
    const userId = 910_051;
    const ownerId = await calendarOwner(userId);
    await keepUntrustedNote(ownerId, "Yoga is on Tuesday");
    scriptModel([
      readUntrustedNote,
      askForGrant(yogaBounds),
      { say: "Tap to allow it." },
    ]);
    await answered(userId, yogaWords, "Tap to allow it.");

    const pending = await pendingOf(ownerId);
    expect(pending.map(({ summary }) => summary)).toEqual([yogaLine]);
    expect(pending.map((card) => card["trust_level"])).toEqual(["untrusted"]);
    expect(await liveGrantsOf(ownerId)).toEqual([]);
  });

  it("covers a later event inside the bounds with no card, and not one outside them", async () => {
    const userId = 910_101;
    const { ownerId, card } = await askedYogaGrant(userId);
    scriptModel([{ say: "It is allowed now." }]);
    await pressApprove(userId, card);
    await vi.waitFor(
      async () => expect(await liveGrantsOf(ownerId)).toHaveLength(1),
      { timeout: 10_000 }
    );

    scriptModel([
      yogaEvent("2026-12-15T18:00:00", "2026-12-15T20:00:00"),
      { say: "Yoga is on." },
    ]);
    await answered(
      userId,
      "put Yoga in Personal on Tuesday 18:00",
      "Yoga is on."
    );
    expect(lastText()).toBe("Yoga is on.");
    expect(await outboxOf(ownerId)).toHaveLength(1);
    expect(await pendingOf(ownerId)).toEqual([]);
    expect(await usesOfOnlyGrant(ownerId)).toBe(1);

    scriptModel([
      yogaEvent("2026-12-16T18:00:00", "2026-12-16T20:00:00"),
      { say: "Wednesday done." },
    ]);
    await answered(
      userId,
      "put Yoga in Personal on Wednesday 18:00",
      "Wednesday done."
    );
    expect(await usesOfOnlyGrant(ownerId)).toBe(1);
    expect(await outboxOf(ownerId)).toHaveLength(1);
  });

  it.each([
    {
      case: "a title that the Owner did not write",
      userId: 910_201,
      bounds: { ...yogaBounds, summary: { values: ["Gym"] } },
      reason: 'title \\"Gym\\" is not in the words',
    },
    {
      case: "a day that the Owner did not write",
      userId: 910_202,
      bounds: {
        ...yogaBounds,
        startTime: { days: ["Tue", "Wed"], from: "17:00", to: "21:00" },
      },
      reason: "The day Wed is not in the words",
    },
    {
      case: "a calendar name with two calendars",
      userId: 910_203,
      bounds: { ...yogaBounds, calendarId: { name: "Family" } },
      words:
        "always let Billy add Yoga to Family on Tuesdays from 17:00 to 21:00",
      reason: 'Google Calendar has more than one calendar named \\"Family\\"',
    },
    {
      case: "a calendar that does not exist",
      userId: 910_204,
      bounds: { ...yogaBounds, calendarId: { name: "Climbing" } },
      words:
        "always let Billy add Yoga to Climbing on Tuesdays from 17:00 to 21:00",
      reason: 'Google Calendar has no calendar named \\"Climbing\\"',
    },
  ])(
    "makes no card for $case, and the model gets the reason",
    async ({ userId, bounds, words, reason }) => {
      const ownerId = await calendarOwner(userId);
      scriptModel([askForGrant(bounds), { say: "I could not." }]);
      await answered(userId, words ?? yogaWords, "I could not.");

      expect(toolOutputOf(grantsToolName)).toContain(reason);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(await liveGrantsOf(ownerId)).toEqual([]);
    }
  );
});
