import assert from "node:assert/strict";
import { test } from "node:test";

import { pencilTipOf } from "@repo/pen-billy/tools";

import { landsAt, legsOf } from "../src/actors/entrances";
import { pencilMarks } from "../src/actors/pencil";
import { billyAt, filmLook, onPage } from "../src/actors/performance";
import { interruption, visits, work } from "../src/actors/script";
import { cameraAt } from "../src/camera";
import { strokeOffset } from "../src/ink/redrawn";
import { cues, marks, writes } from "../src/story/cues";
import { drawingAt, timeOf } from "../src/story/drawings";
import {
  closingLine,
  drawingsPerSecond,
  filmSeconds,
  framesPerSecond,
  page,
  screen,
} from "../src/story/format";
import { pulseAt } from "../src/story/pulse";
import { boxLeft, taskNames, todos } from "../src/story/todos";

const frames = Array.from(
  { length: Math.round(filmSeconds * framesPerSecond) },
  (_, frame) => frame / framesPerSecond
);

const timesIn = (value: unknown): number[] => {
  if (typeof value === "number") {
    return [value];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(timesIn)
    : [];
};

const tiny = 1e-9;

const viewAt = (time: number) => {
  const { x, y, zoom } = cameraAt(time);
  const width = screen.width / zoom / 2;
  const height = screen.height / zoom / 2;
  return {
    left: x - width,
    right: x + width,
    top: y - height,
    bottom: y + height,
  };
};

test("the film is 30 seconds long", () => {
  assert.equal(filmSeconds, 30);
});

test("every cue is inside the film", () => {
  assert.ok(timesIn(cues).every((time) => time >= 0 && time < filmSeconds));
});

test("the closing words stay on screen for four seconds", () => {
  assert.ok(filmSeconds - cues.closing.deck.to >= 4);
});

test("a drawing stays for five frames", () => {
  const drawings = new Set(frames.map(drawingAt));
  assert.equal(framesPerSecond / drawingsPerSecond, 5);
  assert.equal(drawings.size, Math.ceil(frames.length / 5));
});

test("Billy comes and lands on a new drawing", () => {
  const steps = visits.flatMap((visit) => visit.steps ?? []);
  for (const at of [
    ...visits.map(({ comes }) => comes),
    ...steps.map(({ lands }) => lands),
  ]) {
    assert.ok(Math.abs(timeOf(drawingAt(at)) - at) < 1e-9, `at ${at}`);
  }
});

test("dry ink stays almost still", () => {
  for (const time of frames) {
    const [x, y] = strokeOffset(3, time);
    assert.ok(Math.hypot(x, y) < 0.5, `at ${time}`);
  }
});

test("the list is written line by line from the first second", () => {
  assert.ok(writes[0].from < 0.5);
  for (const [index, { from }] of writes.slice(1).entries()) {
    assert.ok(from > writes[index].from, `line ${index + 2}`);
  }
  for (const [index, { from }] of writes.slice(1, taskNames.length).entries()) {
    assert.ok(from >= writes[index].to, `line ${index + 2}`);
  }
});

test("Billy interrupts the third line", () => {
  assert.equal(taskNames.length, 3);
  assert.equal(writes[2].to, interruption.comes);
  for (const time of frames.filter((at) => at < interruption.comes)) {
    assert.ok(!billyAt(time).isSeen, `Billy is on the page at ${time}`);
  }
});

test("Billy goes to the box of a task and checks it before the next task", () => {
  for (const [index, name] of taskNames.entries()) {
    const { returns, checks } = cues[name];
    assert.ok(returns.to < checks.from, name);
    assert.ok(checks.from - returns.to < 0.5, name);
    const next = legsOf(work).find(({ span }) => span.from >= checks.to - tiny);
    assert.equal(next?.step.line, todos[index + 1].line);
  }
});

test("Billy runs for the first two tasks and leaps for the umbrella", () => {
  const crossings = legsOf(work).filter(
    ({ from, step }) => Math.abs(from[0] - step.x) > 400
  );
  assert.deepEqual(
    crossings.map(({ step }) => step.kind),
    ["run", "run", "run", "leap", "leap"]
  );
});

test("Billy turns over one time in the air and lands upright", () => {
  const { crosses, returns } = cues.umbrella;
  const spins = frames
    .filter((at) => at > crosses.from && at < crosses.to)
    .map((at) => billyAt(at).spin);
  assert.ok(
    spins.every((spin, index) => index === 0 || spin >= spins[index - 1])
  );
  assert.ok(Math.max(...spins) > 6);
  for (const time of frames.filter(
    (at) => at <= crosses.from || at >= crosses.to
  )) {
    assert.equal(billyAt(time).spin, 0, `at ${time}`);
  }
  assert.ok(crosses.to < returns.from);
});

test("Billy sits on the line of a task while he works on it", () => {
  for (const [index, at] of [
    cues.call.talks,
    cues.lake.searches,
    cues.umbrella.looks,
  ].entries()) {
    assert.equal(billyAt(at).place[1], todos[index].line);
  }
});

test("Billy sees the sun and then the rain before he writes the reminder", () => {
  const { crosses, looks, sun, rain, writes: reminds } = cues.umbrella;
  assert.ok(crosses.to <= looks + tiny && looks < sun.from);
  assert.ok(sun.to < rain.from && rain.to < reminds.from);
  assert.ok(billyAt(rain.to).figure.pose.telescope > 0.9);
});

test("Billy goes to the next line as soon as the reminder is written", () => {
  const { writes: reminds, returns } = cues.umbrella;
  assert.ok(returns.from - reminds.to < 0.1);
});

test("Billy looks at the weather, then at the word until he goes", () => {
  const { sun, writes: reminds, returns } = cues.umbrella;
  assert.equal(billyAt(sun.to).facing, 1);
  for (const time of frames.filter(
    (at) => at >= reminds.from && at <= returns.from + 0.3
  )) {
    assert.ok(billyAt(time).facing < -0.99, `at ${time}`);
  }
});

test("Billy runs with his nose in front, and sits when he checks a task", () => {
  for (const name of ["call", "lake"] as const) {
    const { returns } = cues[name];
    const running = billyAt((returns.from + returns.to) / 2);
    assert.ok(running.facing < -0.9 && running.figure.stride.crawl > 0.9, name);
  }
  for (const name of taskNames) {
    const { checks } = cues[name];
    const checking = billyAt(checks.from);
    assert.equal(checking.facing, 1);
    assert.ok(checking.figure.stride.crawl < 0.1, name);
  }
  for (const { crosses } of [cues.lake, cues.umbrella]) {
    assert.equal(billyAt((crosses.from + crosses.to) / 2).facing, 1);
  }
});

test("Billy marks every to-do in order, after it is written", () => {
  assert.equal(marks.length, todos.length);
  for (const [index, { from }] of marks.entries()) {
    assert.ok(from >= writes[index].to, `line ${index + 1} is not written`);
    assert.ok(index === 0 || from >= marks[index - 1].to, `line ${index + 1}`);
  }
});

test("the speed run only gets faster", () => {
  const lands = cues.sweep;
  const waits = lands.slice(1).map((at, index) => at - lands[index]);
  assert.equal(lands.length, todos.length - taskNames.length);
  assert.ok(lands[0] > cues.umbrella.checks.to);
  for (const [index, wait] of waits.slice(1).entries()) {
    assert.ok(wait <= waits[index] + 1e-9, `wait ${index + 2}`);
  }
});

test("the pencil of Billy draws every check, his choice, and the reminder", () => {
  assert.equal(pencilMarks.length, todos.length + 2);
  for (const mark of pencilMarks) {
    const { from, to } = mark;
    for (const time of frames.filter((at) => at >= from && at <= to)) {
      const billy = billyAt(time);
      const [x, y] = onPage(billy, pencilTipOf(billy.figure, filmLook));
      const [endX, endY] = mark.pointAt(time);
      assert.ok(billy.isSeen);
      assert.ok(Math.hypot(x - endX, y - endY) < 6, `at ${time}`);
    }
  }
});

test("Billy ends on the closing line", () => {
  assert.equal(billyAt(cues.closing.waves).place[1], closingLine);
  assert.equal(billyAt(filmSeconds).place[1], closingLine);
});

test("Billy moves without a jump while he is on the page", () => {
  for (const time of frames.slice(1)) {
    const before = billyAt(time - 1 / framesPerSecond);
    const now = billyAt(time);
    const isSeen = before.isSeen && now.isSeen && before.visit === now.visit;
    const [ax, ay] = before.place;
    const [bx, by] = now.place;
    assert.ok(!isSeen || Math.hypot(bx - ax, by - ay) < 70, `at ${time}`);
  }
});

test("the line of a to-do moves only after Billy lands on it", () => {
  const lands = landsAt(interruption);
  assert.equal(pulseAt(lands - 0.01), undefined);
  const highest = Math.max(
    ...frames
      .filter((time) => time >= lands && time < lands + 1)
      .map((time) => pulseAt(time)?.riseAt(boxLeft) ?? 0)
  );
  assert.ok(highest > 3);
});

test("a frame of Billy does not change when a later frame is read", () => {
  const { headY } = billyAt(12).figure.pose;
  billyAt(30);
  assert.equal(billyAt(12).figure.pose.headY, headY);
});

test("the camera stays on the page after the first line", () => {
  for (const time of frames.filter((at) => at >= 3.8)) {
    const { left, right, bottom } = viewAt(time);
    assert.ok(left >= 0 && right <= page.width, `at ${time}`);
    assert.ok(bottom <= page.height, `at ${time}`);
  }
});

test("the camera shows Billy while he works", () => {
  const height = 300;
  for (const time of frames) {
    const { visit, place, isSeen } = billyAt(time);
    const isWorking = time > landsAt(visit) && time < visit.goes;
    if (isSeen && isWorking) {
      const { top, bottom } = viewAt(time);
      assert.ok(place[1] - height > top - 40, `head at ${time}`);
      assert.ok(place[1] < bottom, `feet at ${time}`);
    }
  }
});

test("the camera moves without a jerk", () => {
  const step = 1 / framesPerSecond;
  for (const time of frames.slice(1, -1)) {
    const [before, now, after] = [time - step, time, time + step].map(
      (at) => cameraAt(at).y
    );
    assert.ok(Math.abs(after - 2 * now + before) < 3, `at ${time}`);
  }
});
