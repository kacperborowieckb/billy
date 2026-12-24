import type { SourceData } from "../../page-drawing.ts";
import type { DrawingContext } from "../drawing-context.ts";
import {
  formatOfPart,
  nameOfPart,
  pathOfPart,
  readData,
  readList,
  readNumber,
  reportPart,
  showData,
  withNames,
} from "../drawing-context.ts";
import { drawingElement, element } from "../element.ts";
import { noteNumber } from "../page-tables.ts";
import type { ChartScale } from "./chart-scale.ts";
import { chartScale } from "./chart-scale.ts";
import type { DrawPart } from "./draw-part.ts";

interface ChartSeries {
  readonly name: string;
  readonly values: readonly (number | null)[];
}

const chartKinds = ["bar", "line"] as const;

type ChartKind = (typeof chartKinds)[number];

const letterWidthInText = 0.5;
const lettersBetweenNames = 2;
const usedPartOfGroup = 0.7;

const seriesOf = (
  context: DrawingContext,
  part: Element,
  items: readonly SourceData[]
): readonly ChartSeries[] =>
  [...part.querySelectorAll(":scope > billy-series")].map((series) => ({
    name: nameOfPart(context, series),
    values: items.map((item) =>
      readNumber(withNames(context, { item }), `item.${pathOfPart(series)}`)
    ),
  }));

const centerOf = (index: number, count: number) =>
  ((index + 0.5) / count) * 100;

const seriesClass = (index: number) => `series-${(index % 3) + 1}`;

const drawBars = (series: readonly ChartSeries[], scale: ChartScale) =>
  series.flatMap(({ values }, seriesIndex) => {
    const groupWidth = (100 / values.length) * usedPartOfGroup;
    const barWidth = groupWidth / series.length;
    const zero = scale.heightOf(0);
    return values.flatMap((value, index) => {
      if (value === null) {
        return [];
      }
      const height = scale.heightOf(value);
      return [
        element("div", {
          class: `bar ${seriesClass(seriesIndex)}`,
          style: `left: ${centerOf(index, values.length) - groupWidth / 2 + seriesIndex * barWidth}%; width: ${barWidth}%; bottom: ${Math.min(zero, height)}%; height: ${Math.abs(height - zero)}%`,
        }),
      ];
    });
  });

const segmentsOf = ({ values }: ChartSeries, scale: ChartScale) => {
  const segments: string[][] = [[]];
  for (const [index, value] of values.entries()) {
    if (value === null) {
      segments.push([]);
    } else {
      segments
        .at(-1)
        ?.push(
          `${centerOf(index, values.length)},${100 - scale.heightOf(value)}`
        );
    }
  }
  return segments.filter((segment) => segment.length > 0);
};

const drawLines = (series: readonly ChartSeries[], scale: ChartScale) => [
  drawingElement(
    "svg",
    { preserveAspectRatio: "none", viewBox: "0 0 100 100" },
    series.flatMap((line, seriesIndex) =>
      segmentsOf(line, scale).map((points) =>
        drawingElement("polyline", {
          class: seriesClass(seriesIndex),
          points: points.join(" "),
        })
      )
    )
  ),
  ...series.flatMap(({ values }, seriesIndex) =>
    values.flatMap((value, index) =>
      value === null
        ? []
        : [
            element("div", {
              class: `dot ${seriesClass(seriesIndex)}`,
              style: `left: ${centerOf(index, values.length)}%; bottom: ${scale.heightOf(value)}%`,
            }),
          ]
    )
  ),
];

const nameStep = (names: readonly string[]) => {
  const textSize = Number(
    getComputedStyle(document.documentElement).fontSize.replace("px", "")
  );
  const letters =
    Math.max(...names.map((name) => name.length)) + lettersBetweenNames;
  const room =
    document.documentElement.clientWidth /
    (textSize * letterWidthInText * letters);
  return Math.ceil(names.length / Math.max(1, Math.floor(room)));
};

const drawAxisNames = (names: readonly string[]) => {
  const step = nameStep(names);
  return element(
    "div",
    { class: "names" },
    names.flatMap((name, index) =>
      index % step === 0
        ? [
            element(
              "span",
              { style: `left: ${centerOf(index, names.length)}%` },
              [name]
            ),
          ]
        : []
    )
  );
};

const drawValueCell = (
  value: number | null,
  textOf: (value: number | null) => string
) => {
  const cell = element("td", {}, [textOf(value)]);
  noteNumber(cell, value);
  return cell;
};

interface SpokenTable {
  readonly label: string;
  readonly names: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly textOf: (value: number | null) => string;
}

const drawSpokenTable = ({ label, names, series, textOf }: SpokenTable) => {
  const head = element("tr", {}, [
    element("td"),
    ...series.map(({ name }) => element("th", { scope: "col" }, [name])),
  ]);
  const rows = names.map((name, index) =>
    element("tr", {}, [
      element("th", { scope: "row" }, [name]),
      ...series.map(({ values }) =>
        drawValueCell(values[index] ?? null, textOf)
      ),
    ])
  );
  return element("div", { class: "spoken" }, [
    element("table", {}, [
      element("caption", {}, [label]),
      element("thead", {}, [head]),
      element("tbody", {}, rows),
    ]),
  ]);
};

const kindOf = (context: DrawingContext, part: Element): ChartKind => {
  const name = part.getAttribute("kind") ?? "bar";
  const kind = chartKinds.find((known) => known === name);
  if (kind === undefined) {
    context.report({ kind: "wrong_type", at: `billy-chart kind ${name}` });
  }
  return kind ?? "bar";
};

export const drawChart: DrawPart = (context, part) => {
  const label = nameOfPart(context, part);
  const unit = part.getAttribute("unit");
  const items = readList(context, pathOfPart(part));
  const series = seriesOf(context, part, items);
  if (series.length === 0) {
    reportPart(context, part, "wrong_type");
    return;
  }
  const namePath = `item.${part.getAttribute("x") ?? ""}`;
  const nameFormat = formatOfPart(context, part);
  const names = items.map((item) => {
    const itemContext = withNames(context, { item });
    return showData(itemContext, readData(itemContext, namePath), {
      format: nameFormat,
      at: namePath,
    });
  });
  const textOf = (value: number | null) =>
    showData(context, value, { format: "number", at: label });
  const kind = kindOf(context, part);
  const scale = chartScale(
    series.flatMap(({ values }) => values.filter((value) => value !== null)),
    kind === "bar"
  );
  const longestTick = Math.max(
    ...scale.ticks.map((tick) => textOf(tick).length)
  );
  part.replaceChildren(
    element("figure", {}, [
      element("figcaption", {}, [
        element("span", { class: "label" }, [label]),
        ...(unit === null ? [] : [element("span", { class: "unit" }, [unit])]),
      ]),
      ...(series.length === 1
        ? []
        : [
            element(
              "ul",
              { "aria-hidden": "true", class: "legend" },
              series.map(({ name }, index) =>
                element("li", { class: `${kind}-key ${seriesClass(index)}` }, [
                  name,
                ])
              )
            ),
          ]),
      element(
        "div",
        {
          "aria-hidden": "true",
          class: "plot",
          style: `--tick-width: ${longestTick}ch`,
        },
        [
          element("div", { class: "area" }, [
            ...scale.ticks.map((tick) =>
              element(
                "div",
                {
                  class: tick === 0 ? "tick zero" : "tick",
                  style: `bottom: ${scale.heightOf(tick)}%`,
                },
                [element("span", {}, [textOf(tick)])]
              )
            ),
            ...(kind === "bar"
              ? drawBars(series, scale)
              : drawLines(series, scale)),
          ]),
          drawAxisNames(names),
        ]
      ),
      drawSpokenTable({
        label: unit === null ? label : `${label}, ${unit}`,
        names,
        series,
        textOf,
      }),
    ])
  );
};
