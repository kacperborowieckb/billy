import { describe, expect, it } from "vitest";

import type { LabMapTask } from "../../src/lab/lab-map-values.ts";
import { mapRoutes } from "./map-routes.ts";

const noInstance = { workerUrl: "", token: "", ownerId: "" };

describe("the Map route of Billy Lab", () => {
  it("gives each kind of call from the code, with no Worker", async () => {
    const answer = await mapRoutes["GET /api/map"]?.(
      noInstance,
      new URLSearchParams(),
      ""
    );
    const { tasks } = JSON.parse(answer?.json ?? "") as {
      tasks: readonly LabMapTask[];
    };
    const reply = tasks
      .flatMap(({ calls }) => calls)
      .find(({ name }) => name === "Chat reply");

    expect(answer?.status).toBe(200);
    expect(reply?.system).toContain("Billy");
    expect(
      reply?.tools.some(({ definition }) => definition.deferred === true)
    ).toBe(true);
  }, 30_000);
});
