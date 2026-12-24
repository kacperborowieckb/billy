import { createExecutionContext, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { edge } from "../src/edge/edge.ts";

const deployedCommit = "5e0f2b7c9d1a4e6f8b3c5d7e9f1a2b4c6d8e0f1a";

const readFrom = (
  instance: object,
  token: string | null = env.OPERATOR_TOKEN
) =>
  edge.fetch(
    new Request("https://agent.test/operator/running-version", {
      headers: token === null ? {} : { Authorization: `Bearer ${token}` },
    }),
    { ...env, ...instance },
    createExecutionContext()
  );

describe("the running version Operator route", () => {
  it("answers with the commit that the deploy set", async () => {
    const response = await readFrom({ DEPLOYED_COMMIT: deployedCommit });
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({ commit: deployedCommit });
  });

  it.each([{ DEPLOYED_COMMIT: "" }, { DEPLOYED_COMMIT: undefined }])(
    "answers with a null commit for a deploy with $DEPLOYED_COMMIT",
    async (instance) => {
      const response = await readFrom(instance);
      expect(response.status).toBe(200);
      expect(await response.json()).toStrictEqual({ commit: null });
    }
  );

  it.each([null, "wrong-token"])(
    "shows no commit for the token %s",
    async (token) => {
      const response = await readFrom(
        { DEPLOYED_COMMIT: deployedCommit },
        token
      );
      expect(response.status).toBe(401);
      expect(await response.text()).toBe("");
    }
  );
});
