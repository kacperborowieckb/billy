import { describe, expect, it } from "vitest";

import { verdictOf } from "../../eval/judge-verdict.ts";

const passing = '{"verdict":"pass","reason":"all points hold"}';

describe("the verdict of the judge", () => {
  it.each([`The first point holds.\n\n${passing}\n`])(
    "reads the verdict object that ends the answer",
    (answer) => {
      expect(verdictOf(answer)).toStrictEqual({
        passed: true,
        reason: "all points hold",
      });
    }
  );

  it.each([`${passing}\nOn a second look, this fails.`])(
    "fails an answer that ends with no verdict object",
    (answer) => {
      expect(verdictOf(answer).passed).toBe(false);
    }
  );
});
