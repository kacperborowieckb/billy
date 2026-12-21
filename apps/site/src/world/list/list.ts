import { animate, frame, motionValue } from "motion";

import { billyIn } from "../../billy/billy";
import { paintings } from "../../landscape/paintings";
import { bringToLife } from "../../scripts/scenery";
import { isReduced } from "../../scripts/watch";
import { startGlide } from "../glide";
import { catchUp, eased, mix } from "../pace";
import { find, findAll, unit } from "../scenes";

const readingLine = 0.56;
const strikeShare = 0.62;
const toldFrom = 0.4;
const leap = 0.5;
const sitsAbove = 0.86;
const strikeHeight = 0.6;

interface Line {
  start: number;
  end: number;
  y: number;
}

interface Row {
  middle: number;
  lines: readonly Line[];
}

const linesOf = (ask: HTMLElement, origin: DOMRect): readonly Line[] =>
  [...ask.getClientRects()].map(({ left, right, top, height }) => ({
    start: left - origin.left,
    end: right - origin.left,
    y: top - origin.top + height * strikeHeight,
  }));

const alongLines = (lines: readonly Line[], share: number) => {
  const total = lines.reduce((sum, { start, end }) => sum + end - start, 0);
  let left = total * share;
  for (const line of lines) {
    const width = line.end - line.start;
    if (left <= width) {
      return { x: line.start + left, y: line.y };
    }
    left -= width;
  }
  const last = lines.at(-1);
  return { x: last?.end ?? 0, y: last?.y ?? 0 };
};

const startPaintings = () => {
  bringToLife(find("[data-opening]"), { paintings: [paintings.meadow] });
  bringToLife(find("[data-evening]"), { paintings: [paintings.lake] });
};

export const startList = () => {
  startGlide();
  startPaintings();
  const list = find("[data-list]");
  const pen = find("[data-pen]", list);
  const billy = billyIn(find("[data-billy]", pen));
  const tasks = findAll("[data-task]", list);
  const asks = tasks.map((task) => find("[data-ask-line]", task));
  const outcomes = tasks.map((task) => find("[data-outcome]", task));
  const isWaiting = tasks.map((task) => task.dataset.owner === "asks");
  const isYours = tasks.map((task) => task.dataset.owner === "you");
  const permission = motionValue(0);
  let origin = list.getBoundingClientRect();
  let rows: readonly Row[] = [];
  let goal = 0;
  let reached = 0;
  let drawn = "";

  const measure = () => {
    origin = list.getBoundingClientRect();
    rows = tasks.map((task, index) => {
      const { top, height } = task.getBoundingClientRect();
      const ask = asks[index];
      return {
        middle: top - origin.top + height / 2,
        lines: ask ? linesOf(ask, origin) : [],
      };
    });
    goal = window.innerHeight * readingLine - origin.top;
  };

  const strikeAt = (index: number, share: number) => {
    if (isYours[index]) {
      return 0;
    }
    return isWaiting[index] ? permission.get() : unit(share / strikeShare);
  };

  const draw = () => {
    const first = rows[0]?.middle ?? 0;
    const gap = (rows[1]?.middle ?? 0) - first;
    const shares = rows.map(({ middle }, index) => {
      const next = rows[index + 1]?.middle ?? middle + gap;
      return unit((reached - middle) / (next - middle));
    });
    for (const [index, share] of shares.entries()) {
      const struck = strikeAt(index, share);
      const isOwn = isYours[index] || isWaiting[index];
      const told = isOwn
        ? eased(-0.3, 0.05, (reached - (rows[index]?.middle ?? 0)) / gap)
        : eased(toldFrom, 1, struck);
      asks[index]?.style.setProperty("--struck", struck.toFixed(3));
      outcomes[index]?.style.setProperty("--told", told.toFixed(3));
    }
    const begun = Math.max(
      0,
      rows.findLastIndex(({ middle }) => reached >= middle)
    );
    const share = shares[begun] ?? 0;
    const here = rows[begun];
    const next = rows[begun + 1];
    if (!here) {
      return;
    }
    const from = alongLines(
      here.lines,
      isYours[begun] ? 1 : strikeAt(begun, share)
    );
    const to = next ? alongLines(next.lines, isYours[begun + 1] ? 1 : 0) : from;
    const travel = next ? eased(strikeShare, 1, share) : 0;
    const size = pen.offsetWidth;
    const hop = 4 * travel * (1 - travel) * size * leap;
    const x = Math.max(0, mix(from.x, to.x, travel) - size / 2);
    const y = mix(from.y, to.y, travel) - size * sitsAbove - hop;
    pen.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    pen.classList.add("is-out");
  };

  frame.read(measure, true);
  frame.update(({ delta }) => {
    reached += isReduced() ? goal - reached : catchUp(goal - reached, delta);
    const key = `${Math.round(reached * 4)} ${origin.width} ${rows.at(-1)?.middle} ${permission.get()}`;
    if (key !== drawn) {
      drawn = key;
      frame.render(draw);
    }
  }, true);

  list.addEventListener("click", ({ target }) => {
    const button = target instanceof Element && target.closest("[data-yes]");
    if (!button) {
      return;
    }
    button.closest("[data-task]")?.classList.add("is-allowed");
    billy?.play("hop");
    if (isReduced()) {
      permission.set(1);
    } else {
      animate(permission, 1, { duration: 0.8, ease: "easeInOut" });
    }
  });
};
