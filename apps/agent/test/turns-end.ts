import { expect, vi } from "vitest";

import { rowsOf } from "./forget-test-agent.ts";

export const pendingEvents = (ownerId: string) =>
  rowsOf(ownerId, "SELECT event_id FROM inbox_events WHERE state = 'pending'");

export const turnsEnd = (ownerId: string) =>
  vi.waitFor(async () => expect(await pendingEvents(ownerId)).toEqual([]));

export const jobMessagesSent = (ownerId: string) =>
  vi.waitFor(async () =>
    expect(
      await rowsOf(ownerId, "SELECT message_id FROM background_job_messages")
    ).toEqual([])
  );
