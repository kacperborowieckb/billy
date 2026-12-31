import { expect, vi } from "vitest";

import { advanceUntil } from "./fake-clock.ts";
import { rowsOf } from "./forget-test-agent.ts";

export const pendingEvents = (ownerId: string) =>
  rowsOf(ownerId, "SELECT event_id FROM inbox_events WHERE state = 'pending'");

const expectNoPendingEvent = async (ownerId: string) =>
  expect(await pendingEvents(ownerId)).toEqual([]);

export const turnsEnd = (ownerId: string) =>
  vi.waitFor(() => expectNoPendingEvent(ownerId));

export const turnsEndOnFakeClock = (ownerId: string) =>
  advanceUntil(() => expectNoPendingEvent(ownerId));

export const jobMessagesSent = (ownerId: string) =>
  vi.waitFor(async () =>
    expect(
      await rowsOf(ownerId, "SELECT message_id FROM background_job_messages")
    ).toEqual([])
  );
