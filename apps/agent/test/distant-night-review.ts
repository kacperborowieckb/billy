import { env, runInDurableObject } from "cloudflare:test";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

const distantInstant = "2199-01-01T02:00:00.000Z";

export const setDistantNightReview = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => {
      state.storage.sql.exec(
        "INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('distant-night-review', ?, 'night_review', 'owner', '', ?, 'active', 'distant-night-review', '', ?, ?)",
        ownerId,
        distantInstant,
        distantInstant,
        distantInstant
      );
    }
  );
