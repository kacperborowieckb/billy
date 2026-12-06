import assert from "node:assert/strict";
import { test } from "node:test";

import { Option } from "effect";

import {
  clientFrameOfText,
  clientFrameText,
  serverFrameOfText,
  serverFrameText,
} from "../src/device-socket.ts";
import type { ProgressFrame } from "../src/routine-progress.ts";

const progress: ProgressFrame = {
  _tag: "Progress",
  routines: [
    {
      routineId: "r1",
      name: "Reading",
      state: "held",
      heldUntil: "2026-12-10",
      metrics: [
        {
          metricId: "done-days",
          name: "Done days",
          unit: "days",
          windows: [
            { label: "Week", values: [2, 5], delta: "+3 vs last week" },
          ],
        },
      ],
    },
  ],
};

test("the app reads the progress of its Routines and gets them back", () => {
  assert.deepEqual(
    clientFrameOfText(clientFrameText({ _tag: "ReadProgress" })),
    Option.some({ _tag: "ReadProgress" })
  );
  assert.deepEqual(
    serverFrameOfText(serverFrameText(progress)),
    Option.some(progress)
  );
});

test("a metric window needs at least two points for its trend line", () => {
  const onePoint = JSON.stringify({
    ...progress,
    routines: [
      {
        ...progress.routines[0],
        metrics: [
          {
            metricId: "done-days",
            name: "Done days",
            unit: "days",
            windows: [{ label: "Week", values: [5], delta: "" }],
          },
        ],
      },
    ],
  });
  assert.equal(Option.isNone(serverFrameOfText(onePoint)), true);
});
