import { writeFileSync } from "node:fs";
import nodePath from "node:path";

import { Effect, Exit } from "effect";
import { describe, expect, it } from "vitest";

import { makeTestDirectory } from "../test-directory.ts";
import { loadEvalCases } from "./eval-cases.ts";

const casesDirectoryWith = (files: Record<string, string>) => {
  const directory = makeTestDirectory("agent-eval-cases-");
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(nodePath.join(directory, name), content);
  }
  return directory;
};

const validCase = `export default {
  description: "A valid case",
  events: [{ text: "keep: buy milk" }],
  checks: [{ check: "note_count", equals: 1 }],
};
`;

const failureMessage = <Value, Failure extends Error>(
  exit: Exit.Exit<Value, Failure>
) =>
  Exit.match(exit, {
    onSuccess: () => "",
    onFailure: String,
  });

describe("Eval Case files", () => {
  it("selects cases by name and refuses an unknown name", async () => {
    const directory = casesDirectoryWith({
      "first.ts": validCase,
      "second.ts": validCase,
    });

    const selected = await Effect.runPromise(
      loadEvalCases({ directory, names: ["second"] })
    );
    const unknown = failureMessage(
      await Effect.runPromiseExit(
        loadEvalCases({ directory, names: ["third"] })
      )
    );

    expect(selected.map((evalCase) => evalCase.name)).toStrictEqual(["second"]);
    expect(unknown).toContain(
      "No Eval Case is named third. Known cases: first, second."
    );
  });
});
