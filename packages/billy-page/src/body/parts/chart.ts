import type { SourceData } from "../../page-drawing.ts";
import { drawWhenPlaced } from "../draw-when-placed.ts";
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
import type { AxisNames } from "./axis-names.ts";
import { axisNamesOf } from "./axis-names.ts";
import type { ChartScale } from "./chart-scale.ts";
import { chartScale } from "./chart-scale.ts";
import type { DrawPart } from "./draw-part.ts";
import { placeNames } from "./place-names.ts";

interface ChartSeries {
  readonly name: string;
  readonly values: readonly (number | null)[];
}

const chartKinds = ["bar", "line"] as const;

type ChartKind = (typeof chartKinds)[number];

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

const valuesIn = (series: readonly ChartSeries[]) =>
  series.flatMap(({ values }) => values.filter((value) => value !== null));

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

interface ChartRows {
  readonly names: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly textOf: (value: number | null) => string;
}

const drawRows = (plot: HTMLElement, { names, series, textOf }: ChartRows) => {
  const values = valuesIn(series);
  const scale = chartScale(values, true);
  const zero = scale.heightOf(0);
  const drawLane = (value: number | null, seriesIndex: number) => {
    const end = value === null ? zero : scale.heightOf(value);
    return element("div", { class: "lane" }, [
      element(
        "div",
        { class: "track" },
        value === null
          ? []
          : [
              element("div", {
                class: `bar ${seriesClass(seriesIndex)}`,
                style: `left: ${Math.min(zero, end)}%; width: ${Math.abs(end - zero)}%`,
              }),
            ]
      ),
      element("span", { class: "value" }, [textOf(value)]),
    ]);
  };
  plot.className = "rows";
  plot.style.setProperty(
    "--value-width",
    `${Math.max(...values.map((value) => textOf(value).length), 1)}ch`
  );
  plot.replaceChildren(
    ...names.map((name, index) =>
      element("div", { class: "row" }, [
        element("div", { class: "name" }, [name]),
        ...series.map((line, seriesIndex) =>
          drawLane(line.values[index] ?? null, seriesIndex)
        ),
      ])
    )
  );
};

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

const drawAxisNames = (names: readonly string[]) =>
  element(
    "div",
    { class: "names" },
    names.map((name) => element("span", {}, [name]))
  );

const spaceBetweenNames = (axis: Element) =>
  Number(getComputedStyle(axis).columnGap.replace("px", ""));

const placeAxisNames = (plot: Element, axis: Element) => {
  const labels = [...axis.children];
  const plotBox = plot.getBoundingClientRect();
  const axisBox = axis.getBoundingClientRect();
  const placed = placeNames(
    labels.map((label) => label.getBoundingClientRect().width),
    { start: plotBox.left - axisBox.left, end: axisBox.width },
    spaceBetweenNames(axis)
  );
  axis.replaceChildren(
    ...placed.flatMap(({ index, left }) => {
      const label = labels[index];
      label?.setAttribute("style", `left: ${left}px`);
      return label === undefined ? [] : [label];
    })
  );
  return placed.length === labels.length;
};

const drawValueCell = (
  value: number | null,
  textOf: (value: number | null) => string
) => {
  const cell = element("td", {}, [textOf(value)]);
  noteNumber(cell, value);
  return cell;
};

interface DrawnChart {
  readonly kind: ChartKind;
  readonly names: AxisNames;
  readonly series: readonly ChartSeries[];
  readonly textOf: (value: number | null) => string;
}

const drawPlot = (
  plot: HTMLElement,
  { kind, names, series, textOf }: DrawnChart
) => {
  const scale = chartScale(valuesIn(series), kind === "bar");
  const ticks = scale.ticks.map((tick) => ({ tick, text: textOf(tick) }));
  const axis = drawAxisNames(names.short);
  plot.className = "plot";
  plot.style.setProperty(
    "--tick-width",
    `${Math.max(...ticks.map(({ text }) => text.length))}ch`
  );
  plot.replaceChildren(
    element("div", { class: "area" }, [
      ...ticks.map(({ tick, text }) =>
        element(
          "div",
          {
            class: tick === 0 ? "tick zero" : "tick",
            style: `bottom: ${scale.heightOf(tick)}%`,
          },
          [element("span", {}, [text])]
        )
      ),
      ...(kind === "bar" ? drawBars(series, scale) : drawLines(series, scale)),
    ]),
    axis
  );
  const showsEachName = placeAxisNames(plot, axis);
  if (kind === "bar" && names.areThings && !showsEachName) {
    drawRows(plot, { names: names.short, series, textOf });
  }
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
  const names = axisNamesOf(
    context,
    items.map((item) => readData(withNames(context, { item }), namePath)),
    { format: formatOfPart(context, part), at: namePath }
  );
  const textOf = (value: number | null) =>
    showData(context, value, { format: "number", at: label });
  const kind = kindOf(context, part);
  const plot = element("div", { "aria-hidden": "true" });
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
      plot,
      drawSpokenTable({
        label: unit === null ? label : `${label}, ${unit}`,
        names: names.full,
        series,
        textOf,
      }),
    ])
  );
  drawWhenPlaced(plot, () => drawPlot(plot, { kind, names, series, textOf }));
};
