import assert from "node:assert/strict";
import { test } from "node:test";

import {
  chosenRoutinesOf,
  everyRoutineChoice,
  routineChoicesOf,
  routineStateText,
} from "../src/progress/progress-choices.ts";

const routine = (routineId, name, state = "active") => ({
  routineId,
  name,
  state,
  metrics: [],
});

const reading = routine("r1", "Read");

const gym = routine("r2", "Gym", "paused");

const secondReading = routine("r3", "Read");

test("the chips are All and one chip for each Routine, with a unique label", () => {
  const choices = routineChoicesOf([reading, gym, secondReading]);

  assert.deepEqual(
    choices.map(({ label }) => label),
    [everyRoutineChoice, "Read", "Gym", "Read 2"]
  );
  assert.deepEqual(chosenRoutinesOf(choices, "Read 2"), [secondReading]);
  assert.deepEqual(chosenRoutinesOf(choices, everyRoutineChoice), [
    reading,
    gym,
    secondReading,
  ]);
});

test("a chip of a forgotten Routine falls back to every Routine", () => {
  const choices = routineChoicesOf([gym]);

  assert.deepEqual(chosenRoutinesOf(choices, "Read"), [gym]);
});

test("a paused or held Routine says so; an active one says nothing", () => {
  assert.equal(routineStateText(reading), undefined);
  assert.equal(routineStateText(gym), "Paused");
  assert.match(
    routineStateText({ ...reading, state: "held", heldUntil: "2026-12-10" }),
    /^On hold until /u
  );
});
