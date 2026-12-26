import assert from "node:assert/strict";
import { test } from "node:test";

import { happenings, kinds } from "../sound/happenings";
import { mixed } from "../sound/mix";
import { sampleRate } from "../sound/track";
import { voices } from "../sound/voices";
import { filmSeconds } from "../src/story/format";

test("every moment that makes a sound is in the film", () => {
  for (const kind of kinds) {
    assert.ok(happenings[kind].length > 0, kind);
    for (const { at, seconds } of happenings[kind]) {
      assert.ok(at >= 0 && at + seconds < filmSeconds, `${kind} at ${at}`);
    }
  }
});

test("each moment has a sound", () => {
  for (const kind of kinds) {
    for (const happening of happenings[kind]) {
      const sounds = voices[kind](happening);
      assert.ok(sounds.length > 0, kind);
      assert.ok(
        sounds.every(({ samples }) => samples.some((value) => value !== 0)),
        kind
      );
    }
  }
});

test("the sound is as long as the film and never too loud", () => {
  const { left, right } = mixed(filmSeconds);
  assert.equal(left.length, filmSeconds * sampleRate);
  for (const side of [left, right]) {
    assert.ok(side.every((value) => Math.abs(value) < 0.7));
  }
});
