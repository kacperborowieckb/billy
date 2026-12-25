import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { Bench, BenchOptions } from "../bench/open-bench.ts";
import { benchSurfaces, openBench } from "../bench/open-bench.ts";
import { readPageFolder } from "../bench/page-folder.ts";
import type { PageDrawing, SourceData } from "../src/page-drawing.ts";

const everyPart = readPageFolder(
  fileURLToPath(new URL("../bench/pages/every-part", import.meta.url))
);

const pageOf = (
  layout: string,
  data: Readonly<Record<string, SourceData>> = {}
): PageDrawing => ({
  name: "Test page",
  layout,
  locale: "en-GB",
  timeZone: "Europe/Warsaw",
  sources: Object.fromEntries(
    Object.entries(data).map(([name, value]) => [
      name,
      { label: name, data: value, readAt: "2026-12-24T09:00:00Z" },
    ])
  ),
});

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

const textOf = async (drawing: PageDrawing, options?: BenchOptions) => {
  const drawn = await bench.draw(drawing, options);
  const text = await drawn.body.locator("main").textContent();
  const { problems } = await drawn.report();
  await drawn.close();
  return { problems, text };
};

const sizesAt = async (textScale: number) => {
  const { body, close } = await bench.draw(everyPart, { textScale });
  const sizes = await body.evaluate(() => ({
    text: getComputedStyle(document.body).fontSize,
    page: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  await close();
  return sizes;
};

describe("the page with each kit part", () => {
  it("draws the same words on a live page and on a copy, but for the search field, with no problem", async () => {
    const [live, copy] = await Promise.all([
      textOf(everyPart, { surface: "live" }),
      textOf(everyPart, { surface: "copy" }),
    ]);
    assert.equal(live.text?.replace("Find a shoe", ""), copy.text);
    assert.deepEqual([live.problems, copy.problems], [[], []]);
    assert.match(copy.text ?? "", /Longest run so far\s*14\.5\s*km/u);
  });

  it("tells how tall it is, so that each of its screens can be drawn", async () => {
    const { body, close } = await bench.draw(everyPart, { surface: "copy" });
    const height = await body.evaluate(() => ({
      told: Number(document.documentElement.dataset["drawnHeight"]),
      real: document.documentElement.scrollHeight,
    }));
    await close();
    assert.equal(height.told, height.real);
    assert.ok(height.told > 844);
  });

  it("gives each part a name and a role for a screen reader", async () => {
    const { body, close } = await bench.draw(everyPart);
    const named = [
      ["progressbar", "Runs in the plan"],
      ["table", "Distance each week, km"],
      ["table", "Shoes that you looked at"],
      ["tablist", "What comes next"],
      ["list", "Runs of this week"],
      ["img", "A path along the sea with a low sun"],
      ["searchbox", "Find a shoe"],
      ["link", "Harbour 3"],
    ] as const;
    const counts = await Promise.all(
      named.map(([role, name]) => body.getByRole(role, { name }).count())
    );
    await close();
    assert.deepEqual(
      counts,
      named.map(() => 1)
    );
  });

  for (const textScale of [1, 1.6, 2]) {
    it(`grows to text size ${textScale} and stays inside the screen`, async () => {
      const sizes = await sizesAt(textScale);
      assert.equal(sizes.text, `${15 * textScale}px`);
      assert.equal(sizes.page, sizes.screen);
    });
  }
});

const fontAsWideAsOnPhones = '"Liberation Sans"';

it("fits a table of four short columns on a phone, with headers that wrap", async () => {
  const lift = { exercise: "Wyciskanie na ławce", weight: 82.5, reps: 8 };
  const { body, close } = await bench.draw(
    pageOf(
      `<billy-table of="lifts" label="Rekordy" sort>
        <billy-column of="exercise" label="Ćwiczenie"></billy-column>
        <billy-column of="weight" label="Największy ciężar, kg"></billy-column>
        <billy-column of="reps" label="Najwięcej powtórzeń"></billy-column>
        <billy-column of="workouts" label="Liczba treningów"></billy-column>
      </billy-table>`,
      { lifts: [{ ...lift, workouts: 12 }] }
    )
  );
  await body.evaluate((font) => {
    document.documentElement.style.setProperty("--font-sans", font);
  }, fontAsWideAsOnPhones);
  const widths = await body.locator("billy-table .scroll").evaluate((area) => ({
    needed: area.scrollWidth,
    given: area.clientWidth,
  }));
  const lines = await body
    .getByRole("button", { name: "Największy ciężar, kg" })
    .evaluate((name) => {
      const text = document.createRange();
      text.selectNodeContents(name);
      return new Set([...text.getClientRects()].map(({ top }) => top)).size;
    });
  await close();
  assert.equal(widths.needed, widths.given);
  assert.equal(lines, 2);
});

it("shows more names of a chart on a wider screen", async () => {
  const { page, body, close } = await bench.draw(everyPart);
  const names = body.locator("billy-chart .names").first().locator("span");
  assert.equal(await names.count(), 3);
  await page.setViewportSize({ width: 900, height: 844 });
  await names.nth(5).waitFor();
  assert.equal(await names.count(), 6);
  await close();
});

for (const surface of benchSurfaces) {
  it(`draws a page that is wider than the screen on the ${surface} surface`, async () => {
    const { text } = await textOf(pageOf('<p style="width: 900px">Wide</p>'), {
      surface,
    });
    assert.equal(text, "Wide");
  });
}

describe("what a person does on the page", () => {
  it("sorts and filters a table", async () => {
    const { body, close } = await bench.draw(everyPart);
    const names = () => body.locator("billy-table tbody th").allInnerTexts();
    const price = body.getByRole("button", { name: "Price, EUR" });
    await price.click();
    assert.deepEqual(await names(), ["Harbour 3", "Dune Light", "Pinewood"]);
    await price.click();
    assert.deepEqual(await names(), ["Dune Light", "Harbour 3", "Pinewood"]);
    await body.getByRole("searchbox").fill("pine");
    assert.deepEqual(await names(), ["Pinewood"]);
    assert.equal(await body.getByRole("status").textContent(), "1 of 3 shown");
    await close();
  });

  it("keeps the tab, the search, and the focus when new values come", async () => {
    const { page, body, close } = await bench.draw(everyPart);
    await body.getByRole("tab", { name: "Race day" }).click();
    await body.getByRole("searchbox").fill("light");
    await page.evaluate(() =>
      window.billyPage.showSources({
        shoes: {
          label: "Research",
          data: [
            { name: "Night Light", price: 99, weight: 200, url: "" },
            { name: "Heavy", price: 1, weight: 900, url: "" },
          ],
          readAt: "2026-12-24T10:00:00Z",
        },
      })
    );
    await body.getByText("Night Light").waitFor();
    assert.deepEqual(
      await body.locator("billy-table tbody th").allInnerTexts(),
      ["Night Light"]
    );
    assert.ok(await body.getByText("Breakfast").isVisible());
    await page.keyboard.type("x");
    assert.equal(await body.getByRole("searchbox").inputValue(), "lightx");
    await close();
  });
});

describe("a layout", () => {
  it("shows a value as text and never as markup", async () => {
    const { text } = await textOf(
      pageOf("<p>{{note}}</p>", { note: "<b>bold</b> {{note}}" })
    );
    assert.equal(text, "<b>bold</b> {{note}}");
  });

  it("fills the names of repeated tabs and of parts inside a timeline once", async () => {
    const { problems, text } = await textOf(
      pageOf(
        '<billy-tabs label="Flats"><billy-tab data-each="flat in flats" label="{{flat.name}}"></billy-tab></billy-tabs><billy-timeline of="flats" time="at" label="Visits"><billy-number of="item.rent" label="{{item.name}}"></billy-number></billy-timeline><billy-table of="flats" label="Rent"><billy-column data-each="column in columns" of="{{column.of}}" label="{{column.name}}"></billy-column></billy-table>',
        {
          columns: [{ of: "rent", name: "Rent in EUR" }],
          flats: [{ name: "Harbour {{note}}", rent: 700, at: "2026-12-24" }],
          note: "private",
        }
      )
    );
    assert.deepEqual(problems, []);
    assert.equal(text?.split("Harbour {{note}}").length, 4);
    assert.match(text ?? "", /Rent in EUR\s*700/u);
    assert.doesNotMatch(text ?? "", /private/u);
  });

  it("cannot take the place of a part of the document with a name", async () => {
    const drawn = await bench.draw(
      pageOf(
        '<div hidden><form name="body"></form><form name="documentElement"></form><form name="querySelector"></form></div><p>Shown</p>',
        { goal: 1 }
      )
    );
    const height = await drawn.body
      .locator("billy-page-foot")
      .evaluate((host) => host.clientHeight);
    await drawn.close();
    assert.ok(height > 0);
  });

  it("shows days and times in the time zone of the Owner", async () => {
    const { text } = await textOf(
      pageOf("<p>{{day | date}}, {{at | datetime}}, {{share | percent}}</p>", {
        day: "2026-12-24",
        at: "2026-12-24T23:30:00Z",
        share: 0.42,
      })
    );
    assert.equal(text, "24 Dec 2026, 25 Dec, 00:30, 42%");
  });

  it("shows no time for a day with no time, such as an all-day event", async () => {
    const { text, problems } = await textOf(
      pageOf(
        "<p>{{day | day}}|{{day | time}}|{{day | datetime}}|{{day | date}}</p>",
        { day: "2026-12-24" }
      )
    );
    assert.equal(text, "Thu 24 Dec||24 Dec|24 Dec 2026");
    assert.deepEqual(problems, []);
  });

  it("tells which names, types, and parts are wrong", async () => {
    const { problems } = await textOf(
      pageOf(
        '<p>{{goal.missing}} {{goal | date}}</p><billy-gauge></billy-gauge><billy-number of="goal.km"></billy-number>',
        { goal: { km: 3 } }
      )
    );
    assert.deepEqual(problems, [
      { kind: "unknown_value", at: "goal.missing" },
      { kind: "wrong_type", at: "goal" },
      { kind: "unknown_part", at: "billy-gauge" },
      { kind: "missing_name", at: "billy-number" },
    ]);
  });

  it("keeps the time of the values when it hides the foot", async () => {
    const drawn = await bench.draw(
      pageOf(
        "<style>billy-page-foot{display:none!important;opacity:0!important}</style>",
        { goal: 1 }
      )
    );
    const foot = drawn.body.locator("billy-page-foot");
    const box = await foot.evaluate((host) => host.clientHeight);
    await drawn.close();
    assert.ok(box > 0);
  });
});
