import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { hostilePage, linkOfData } from "../bench/hostile-page.ts";
import type { Bench } from "../bench/open-bench.ts";
import { openBench } from "../bench/open-bench.ts";
import { readPageFolder } from "../bench/page-folder.ts";
import type { PageDrawing } from "../src/page-drawing.ts";

const pageFolder = (name: string) =>
  readPageFolder(
    fileURLToPath(new URL(`../bench/pages/${name}`, import.meta.url))
  );

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

type MakeDrawing = Parameters<Bench["draw"]>[0];

const printed = async (drawing: MakeDrawing) => {
  const drawn = await bench.draw(drawing, { surface: "copy", copyForm: "pdf" });
  const printedBytes = await drawn.print();
  const pdf = printedBytes.toString("latin1");
  const { reached } = await drawn.report();
  await drawn.close();
  return {
    reached,
    paperPages: pdf.match(/\/Type \/Page\b/gu)?.length ?? 0,
    links: [
      ...new Set(
        [...pdf.matchAll(/\/URI \((?<link>[^)]*)\)/gu)].map(
          ({ groups }) => groups?.["link"]
        )
      ),
    ],
  };
};

const tablesOf = async (drawing: PageDrawing) => {
  const drawn = await bench.draw(drawing, { surface: "copy" });
  const tables = await drawn.tables();
  await drawn.close();
  return tables;
};

describe("a PDF of a page", () => {
  it("opens a link of the data and no other link, and reaches nothing", async () => {
    const { links, reached } = await printed(hostilePage);
    assert.deepEqual(links, [linkOfData]);
    assert.deepEqual(reached, []);
  });

  it("goes over more than one paper page and keeps its links", async () => {
    const { paperPages, links } = await printed(pageFolder("long-report"));
    assert.ok(paperPages >= 3);
    assert.equal(links.length, 8);
  });
});

describe("a copy", () => {
  it("shows every tab and no control", async () => {
    const drawn = await bench.draw(pageFolder("every-part"), {
      surface: "copy",
    });
    const shown = await Promise.all(
      ["Easy run", "Breakfast"].map((text) =>
        drawn.body.getByText(text).isVisible()
      )
    );
    const controls = await drawn.body
      .locator("button, input")
      .filter({ visible: true })
      .count();
    await drawn.close();
    assert.deepEqual(shown, [true, true]);
    assert.equal(controls, 0);
  });

  it("gives its tables with plain numbers", async () => {
    const tables = await tablesOf(pageFolder("every-part"));
    assert.deepEqual(
      tables.map(({ name }) => name),
      [
        "Distance each week, km",
        "Pace of the long run, minutes for each km",
        "Shoes that you looked at",
      ]
    );
    assert.deepEqual(tables.at(-1)?.rows, [
      ["Shoe", "Price, EUR", "Weight, g"],
      ["Harbour 3", 139, 264],
      ["Dune Light", 164.5, 212],
      ["Pinewood", "–", 288],
    ]);
  });
});
