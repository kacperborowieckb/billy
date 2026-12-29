import { describe, expect, it } from "vitest";

import { loadToolsToolName } from "../src/deferred-tools/load-tools-names.ts";
import { labMapOf, mapCoverageProblemsOf } from "../src/lab/lab-map.ts";
import { abilitiesInText } from "../src/personal-agent/abilities-list.ts";
import { modelTasks } from "../src/personal-agent/storage-values.ts";
import { alwaysLoadedTokenLimit, coreToolNames } from "./every-tool-set.ts";
import { shippedMapState } from "./shipped-map-state.ts";

const callNamed = async (
  name: string,
  ...options: Parameters<typeof labMapOf>
) => {
  const tasks = await labMapOf(...options);
  const call = tasks
    .flatMap(({ calls }) => calls)
    .find((kind) => kind.name === name);
  if (call === undefined) {
    throw new Error(`The Map has no ${name}`);
  }
  return call;
};

describe("The Map of Billy Lab", () => {
  it("covers each Model Task and each kind of run", () => {
    expect(mapCoverageProblemsOf({ tasks: modelTasks })).toEqual([]);
  });

  it("shows the 10 Core tools and load_tools as the only tools that a chat reply always loads, under 10,000 estimated tokens", async () => {
    const { tools } = await callNamed("Chat reply", shippedMapState);
    const alwaysLoaded = tools.filter(
      ({ definition }) => definition.deferred !== true
    );

    expect(
      alwaysLoaded.map(({ definition }) => definition.name).toSorted()
    ).toEqual([...coreToolNames, loadToolsToolName].toSorted());
    expect(
      alwaysLoaded.reduce(
        (total, { estimatedTokens }) => total + estimatedTokens,
        0
      )
    ).toBeLessThan(alwaysLoadedTokenLimit);
  });

  it("has a system text that names the group of each tool on demand", async () => {
    const { system, tools } = await callNamed("Chat reply", shippedMapState);
    const abilities = abilitiesInText(system);

    expect(abilities.get("routines")?.group).toBe("Routines");
    expect(
      tools
        .filter(({ definition }) => definition.deferred === true)
        .map(({ definition }) => definition.name)
        .filter((name) => !abilities.has(name))
    ).toEqual([]);
  });
});
