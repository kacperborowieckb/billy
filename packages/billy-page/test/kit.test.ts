import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { Bench, BenchOptions, BenchSurface } from "../bench/open-bench.ts";
import { benchSurfaces, openBench } from "../bench/open-bench.ts";
import { readPageFolder } from "../bench/page-folder.ts";
import type { PageDrawing, SourceData } from "../src/page-drawing.ts";

const everyPart = readPageFolder(
  fileURLToPath(new URL("../bench/pages/every-part", import.meta.url))
);

const flats = readPageFolder(
  fileURLToPath(new URL("../bench/pages/flats", import.meta.url))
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

const daysFrom = (first: string, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    day: new Date(Date.parse(first) + index * 86_400_000)
      .toISOString()
      .slice(0, 10),
    value: index,
  }));

const chartOf = (x: string, attributes = "") =>
  `<billy-chart of="list" x="${x}" label="Total" ${attributes}><billy-series of="value" label="Total"></billy-series></billy-chart>`;

const axisNames = async (drawing: PageDrawing, options?: BenchOptions) => {
  const { body, close } = await bench.draw(drawing, options);
  const names = await body.locator("billy-chart .names span").allInnerTexts();
  await close();
  return names;
};

const sidesOfNames = async (drawing: PageDrawing, options?: BenchOptions) => {
  const { body, close } = await bench.draw(drawing, options);
  const sides = await body.evaluate(() => {
    const main = document.querySelector("main")?.getBoundingClientRect();
    return [
      ...document.querySelectorAll("billy-chart :is(.names span, .name)"),
    ].map((name) => {
      const { left, right } = name.getBoundingClientRect();
      return {
        left,
        right,
        isInside:
          left >= (main?.left ?? 0) - 0.5 && right <= (main?.right ?? 0) + 0.5,
      };
    });
  });
  await close();
  return sides;
};

const pageOfDays = (...days: string[]) =>
  pageOf(chartOf("day", 'format="date"'), {
    list: days.map((day) => ({ day, value: 1 })),
  });

describe("the names on the axis of a chart", () => {
  it("shows more of them on a wider screen", async () => {
    const { page, body, close } = await bench.draw(
      pageOf(chartOf("day"), { list: daysFrom("2026-11-02", 20) })
    );
    const names = body.locator("billy-chart .names span");
    const onPhone = await names.count();
    await page.setViewportSize({ width: 900, height: 844 });
    await names.nth(onPhone).waitFor();
    assert.ok(onPhone > 1);
    await close();
  });

  it("writes days, weeks, and months short and in the locale of the Owner", async () => {
    const weeks = pageOf(chartOf("group"), {
      list: [
        { group: "week of 2026-11-30", value: 1 },
        { group: "week of 2026-12-07", value: 2 },
      ],
    });
    const months = pageOf(chartOf("group"), {
      list: [
        { group: "2026-11", value: 1 },
        { group: "2026-12", value: 2 },
      ],
    });
    assert.deepEqual(await axisNames(weeks), ["30 Nov", "7 Dec"]);
    assert.deepEqual(await axisNames({ ...weeks, locale: "pl-PL" }), [
      "30 lis",
      "7 gru",
    ]);
    assert.deepEqual(
      await axisNames({ ...months, timeZone: "America/New_York" }),
      ["Nov", "Dec"]
    );
  });

  it("leaves out the year that a format asks for, but not when two years have the same day", async () => {
    assert.deepEqual(await axisNames(pageOfDays("2026-11-30", "2026-12-07")), [
      "30 Nov",
      "7 Dec",
    ]);
    assert.deepEqual(await axisNames(pageOfDays("2025-11-30", "2026-11-30")), [
      "30 Nov 2025",
      "30 Nov 2026",
    ]);
  });

  it("keeps the full day in the table for a screen reader", async () => {
    const { body, close } = await bench.draw(flats);
    const table = body.getByRole("table", { name: "New offers each week" });
    assert.equal(
      await table.getByRole("rowheader", { name: "30 Nov 2026" }).count(),
      1
    );
    await close();
  });

  for (const textScale of [1, 2]) {
    it(`stay inside the page and apart at text size ${textScale}`, async () => {
      const line = pageOf(chartOf("name", 'kind="line"'), {
        list: ["A first name that is long", "A second one", "A third one"].map(
          (name, value) => ({ name, value })
        ),
      });
      const [ofFlats, ofLine] = await Promise.all([
        sidesOfNames(flats, { textScale }),
        sidesOfNames(line, { textScale }),
      ]);
      assert.ok(ofFlats.length > 3 && ofLine.length > 0);
      assert.ok([...ofFlats, ...ofLine].every(({ isInside }) => isInside));
      assert.ok(
        ofFlats
          .slice(3)
          .every(
            ({ left }, index, weeks) =>
              index === 0 || left > (weeks[index - 1]?.right ?? 0)
          )
      );
    });
  }

  it("names every bar when long names do not fit side by side", async () => {
    const { body, close } = await bench.draw(flats);
    const rows = body.locator("billy-chart .row");
    assert.deepEqual(await rows.locator(".name").allInnerTexts(), [
      "Harbour Street, top floor",
      "Mill Lane with a garden",
      "Old Brewery, two rooms",
    ]);
    assert.deepEqual(await rows.locator(".value").allInnerTexts(), [
      "750",
      "785",
      "815",
    ]);
    await close();
  });

  it("draws a chart that was in a closed tab when the tab opens", async () => {
    const { body, close } = await bench.draw(
      pageOf(
        `<billy-tabs label="Views"><billy-tab label="Words"><p>Words</p></billy-tab><billy-tab label="Days">${chartOf("day")}</billy-tab></billy-tabs>`,
        { list: daysFrom("2026-11-02", 3) }
      )
    );
    await body.getByRole("tab", { name: "Days" }).click();
    await body.locator("billy-chart .names").getByText("3 Nov").waitFor();
    await close();
  });
});

const comparisonAt = async (textScale: number) => {
  const { body, close } = await bench.draw(flats, { textScale });
  const seen = await body.locator("billy-comparison").evaluate((part) => ({
    form: part.querySelector("table")?.dataset["form"],
    page: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
    topsOfFirstFact: [
      ...part.querySelectorAll("tbody tr:first-child .value"),
    ].map((value) => value.getBoundingClientRect().top),
    cutWords: [...part.querySelectorAll("th, .value")].filter(
      (place) => place.scrollWidth > place.clientWidth
    ).length,
  }));
  await close();
  return seen;
};

describe("a comparison", () => {
  it("puts the things next to each other on a phone", async () => {
    const { form, page, screen, topsOfFirstFact, cutWords } =
      await comparisonAt(1);
    assert.equal(form, "columns");
    assert.equal(new Set(topsOfFirstFact).size, 1);
    assert.equal(topsOfFirstFact.length, 3);
    assert.deepEqual([page, cutWords], [screen, 0]);
  });

  it("puts the things below each fact when large words need more room", async () => {
    const { form, page, screen, cutWords } = await comparisonAt(2);
    assert.equal(form, "lines");
    assert.deepEqual([page, cutWords], [screen, 0]);
  });

  it("is one table with the things as columns, for a screen reader and for a copy", async () => {
    const { body, close, tables } = await bench.draw(flats, {
      surface: "copy",
    });
    const table = body.getByRole("table", { name: "Side by side" });
    assert.equal(await table.getByRole("columnheader").count(), 3);
    assert.equal(await table.getByRole("rowheader").count(), 7);
    const [first] = await tables();
    await close();
    assert.equal(first?.name, "Side by side");
    assert.deepEqual(first.rows.slice(0, 2), [
      [
        "",
        "Harbour Street, top floor",
        "Mill Lane with a garden",
        "Old Brewery, two rooms",
      ],
      ["Rent, EUR a month", 640, 690, 745],
    ]);
  });
});

const areSeen = async (drawing: PageDrawing, selector: string) => {
  const { body, close } = await bench.draw(drawing);
  const sizes = await body
    .locator(selector)
    .evaluateAll((labels) =>
      labels.map((label) => label.getBoundingClientRect().width > 1)
    );
  await close();
  return sizes;
};

describe("a heading that stands two times", () => {
  const data = { list: daysFrom("2026-11-02", 3), goal: 3 };

  it("hides the label of a part under a heading with the same words, and keeps its name", async () => {
    const parts = `<h2>total:</h2><p>All of it</p>${chartOf("day")}
      <h2>Total</h2><billy-table of="list" label="Total"><billy-column of="day" label="Day"></billy-column></billy-table>
      <h2>Total</h2><billy-number of="goal" label="Total"></billy-number>
      <h2>Total</h2><billy-progress of="goal" target="goal" label="Total"></billy-progress>`;
    assert.deepEqual(
      await areSeen(
        pageOf(parts, data),
        "billy-chart .label, billy-table caption, billy-number dt, billy-progress .label"
      ),
      [false, false, false, false]
    );
    const { body, close } = await bench.draw(pageOf(parts, data));
    assert.equal(await body.getByRole("table", { name: "Total" }).count(), 2);
    await close();
  });

  it("shows the label under a heading with other words", async () => {
    assert.deepEqual(
      await areSeen(
        pageOf(`<h2>Total</h2><h3>Each day</h3>${chartOf("day")}`, data),
        "billy-chart .label"
      ),
      [true]
    );
  });

  it("hides a first line of a record that says the heading again, but no link", async () => {
    const page = pageOf(
      '<h1>Lisbon plan</h1><ul><li data-each="line in lines">{{line}}</li></ul><h2>Book</h2><p><a href="{{url}}">Book</a></p>',
      {
        lines: ["Lisbon plan", "Friday: Alfama on foot", "Lisbon plan"],
        url: "https://books.example/one",
      }
    );
    assert.deepEqual(await areSeen(page, "li, a"), [false, true, true, true]);
  });
});

const heightsOfPicture = async (surface: BenchSurface) => {
  const drawn = await bench.draw(everyPart, { surface, theme: "dark" });
  const picture = await drawn.picture();
  const page = await drawn.body.evaluate(
    () => document.documentElement.scrollHeight
  );
  await drawn.close();
  return { page, picture: picture.readUInt32BE(20) };
};

const pageAsHighAsTheScreen = (percent: number): PageDrawing => ({
  ...everyPart,
  layout: `<div style="height: ${percent}vh"></div><div style="height: 900px"></div><footer>End</footer>`,
});

describe("the picture of the bench", () => {
  for (const surface of ["live", "app", "telegram"] as const) {
    it(`shows the whole page on the ${surface} surface`, async () => {
      const heights = await heightsOfPicture(surface);
      assert.ok(heights.page > 844);
      assert.ok(heights.picture >= heights.page);
    });
  }

  it("shows all of a page with a part as high as half the screen", async () => {
    const drawn = await bench.draw(pageAsHighAsTheScreen(50));
    const picture = await drawn.picture();
    const end = await drawn.body.locator("footer").boundingBox();
    await drawn.close();
    assert.ok(end !== null && picture.readUInt32BE(20) > end.y);
  });

  it("says that it cannot show a page that grows with the screen", async () => {
    const drawn = await bench.draw(pageAsHighAsTheScreen(100));
    await assert.rejects(
      drawn.picture(),
      /grows with the height of the screen/u
    );
    await drawn.close();
  });

  it("refuses an option that the surface cannot use", async () => {
    await assert.rejects(
      bench.draw(everyPart, { surface: "copy", theme: "dark" }),
      /copy surface cannot use theme/u
    );
    await assert.rejects(
      bench.draw(everyPart, { surface: "telegram", textScale: 2 }),
      /telegram surface cannot use textScale/u
    );
  });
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
