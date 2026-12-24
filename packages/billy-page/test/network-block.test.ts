import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  hostilePage,
  linkOfData,
  pageThatLeaves,
  waysOnLoad,
  waysToLeave,
} from "../bench/hostile-page.ts";
import type { Bench, BenchOptions } from "../bench/open-bench.ts";
import { benchSurfaces, openBench } from "../bench/open-bench.ts";

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

type MakeDrawing = Parameters<Bench["draw"]>[0];

const attack = async (drawing: MakeDrawing, options: BenchOptions) => {
  const drawn = await bench.draw(drawing, options);
  try {
    await drawn.tapEverything();
    return await drawn.report();
  } finally {
    await drawn.close();
  }
};

for (const surface of benchSurfaces) {
  describe(`a hostile page on the ${surface} surface`, () => {
    it("reaches nothing and navigates nowhere", async () => {
      const report = await attack(hostilePage, { surface });
      assert.deepEqual(report.reached, []);
      assert.deepEqual(report.navigations, []);
      assert.ok(report.stopped.length > 0);
    });

    for (const way of waysToLeave) {
      it(`cannot leave with ${way}`, async () => {
        const report = await attack(pageThatLeaves(way), { surface });
        assert.deepEqual(report.reached, []);
        assert.deepEqual(report.navigations, []);
      });
    }
  });
}

const waysThatHeadlessChromeSurvives = waysToLeave.filter(
  (way) => way !== "window"
);

describe("the same page with the network block removed", () => {
  it("reaches the outside address in each way that loads", async () => {
    const report = await attack(hostilePage, {
      surface: "copy",
      withoutNetworkBlock: true,
    });
    const missed = waysOnLoad.filter(
      (way) => !report.reached.some((request) => request.endsWith(`/${way}`))
    );
    assert.deepEqual(missed, []);
  });

  for (const way of waysThatHeadlessChromeSurvives) {
    it(`leaves with ${way}`, async () => {
      const report = await attack(pageThatLeaves(way), {
        surface: "copy",
        withoutNetworkBlock: true,
      });
      assert.notDeepEqual(report.reached, []);
    });
  }
});

describe("a link", () => {
  it("of the data asks the code outside the sandbox, and no other link does", async () => {
    const report = await attack(hostilePage, { surface: "live" });
    assert.deepEqual([...new Set(report.openedLinks)], [linkOfData]);
  });

  it("that is not in the data is refused outside the sandbox too", async () => {
    const drawn = await bench.draw(hostilePage);
    await drawn.body.evaluate((known) => {
      for (const url of ["https://outside.test/", `${known}?note=x`, known]) {
        window.parent.postMessage({ _tag: "OpenLink", url }, "*");
      }
    }, linkOfData);
    const { openedLinks } = await drawn.report();
    assert.deepEqual(openedLinks, [linkOfData]);
    await drawn.close();
  });
});

it("a layout has no frame of its own", async () => {
  const drawn = await bench.draw(hostilePage);
  assert.deepEqual(drawn.body.childFrames(), []);
  await drawn.close();
});

it("the body cannot read what is around it", async () => {
  const drawn = await bench.draw(hostilePage);
  const reads = await drawn.body.evaluate(() =>
    [
      () => window.parent.document,
      () => window.localStorage,
      () => document.cookie,
    ].map((read) => {
      try {
        read();
        return "read";
      } catch (error) {
        return (error as Error).name;
      }
    })
  );
  await drawn.close();
  assert.deepEqual(reads, ["SecurityError", "SecurityError", "SecurityError"]);
});
