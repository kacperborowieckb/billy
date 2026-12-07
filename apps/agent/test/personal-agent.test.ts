import { env, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";

const ownerA = OwnerIdSchema.make("owner-a");

describe("Personal Agent", () => {
  it("keeps one Effect runtime across requests", async () => {
    const agent = await personalAgentFor(env.PERSONAL_AGENT, ownerA);

    const first = await runInDurableObject(
      agent,
      (instance) => instance.runtime
    );
    const second = await runInDurableObject(
      agent,
      (instance) => instance.runtime
    );

    expect(second).toBe(first);
  });
});
