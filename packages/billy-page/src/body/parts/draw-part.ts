import type { DrawingContext } from "../drawing-context.ts";
import { reportPart } from "../drawing-context.ts";
import { drawChart } from "./chart.ts";
import { drawComparison } from "./comparison.ts";
import { drawNumber } from "./number.ts";
import { drawPicture } from "./picture.ts";
import { drawProgress } from "./progress.ts";
import { drawTable } from "./table.ts";
import { drawTabs } from "./tabs.ts";
import { drawTimeline } from "./timeline.ts";

export type FillNodes = (
  context: DrawingContext,
  parent: Element | DocumentFragment
) => void;

export type DrawPart = (
  context: DrawingContext,
  part: Element,
  fillNodes: FillNodes
) => void;

const partPrefix = "billy-";

const fillTab: DrawPart = (context, part, fillNodes) =>
  fillNodes(context, part);

const parts: Readonly<Record<string, DrawPart>> = {
  "billy-chart": drawChart,
  "billy-comparison": drawComparison,
  "billy-number": drawNumber,
  "billy-picture": drawPicture,
  "billy-progress": drawProgress,
  "billy-tab": fillTab,
  "billy-table": drawTable,
  "billy-tabs": drawTabs,
  "billy-timeline": drawTimeline,
};

export const isPart = (target: Element) =>
  target.localName.startsWith(partPrefix);

export const drawPart: DrawPart = (context, part, fillNodes) => {
  const draw = Object.hasOwn(parts, part.localName)
    ? parts[part.localName]
    : undefined;
  if (draw === undefined) {
    reportPart(context, part, "unknown_part");
    fillNodes(context, part);
    return;
  }
  draw(context, part, fillNodes);
};
