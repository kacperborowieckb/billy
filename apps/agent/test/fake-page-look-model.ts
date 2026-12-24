import { MockLanguageModelV4 } from "ai/test";

import { reportLookToolName } from "../src/billy-page/page-look-names.ts";

type ScriptedPageLook =
  | { readonly problems: readonly string[] }
  | { readonly say: string }
  | { readonly error: string };

const looks: ScriptedPageLook[] = [];

const open: Promise<null> = Promise.resolve(null);

let gate = open;

export const holdPageLook = () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  gate = promise;
  return () => {
    resolve(null);
  };
};

const goodPage: ScriptedPageLook = { problems: [] };

export const scriptPageLooks = (steps: readonly ScriptedPageLook[]) => {
  looks.splice(0, looks.length, ...steps);
};

export const fakePageLookModel = new MockLanguageModelV4({
  provider: "fake",
  modelId: "fake-page-look-model",
  doGenerate: async () => {
    await gate;
    const look = looks.shift() ?? goodPage;
    if ("error" in look) {
      throw new Error(look.error);
    }
    return {
      content:
        "say" in look
          ? [{ type: "text", text: look.say }]
          : [
              {
                type: "tool-call",
                toolCallId: `page-look-${fakePageLookModel.doGenerateCalls.length}`,
                toolName: reportLookToolName,
                input: JSON.stringify(look),
              },
            ],
      finishReason:
        "say" in look
          ? { unified: "stop", raw: "stop" }
          : { unified: "tool-calls", raw: "tool_calls" },
      usage: {
        inputTokens: { total: 900, noCache: 900, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 40, text: 40, reasoning: 0 },
      },
      warnings: [],
    };
  },
});

export const resetPageLookModel = () => {
  looks.length = 0;
  gate = open;
  fakePageLookModel.doGenerateCalls.length = 0;
};

export const pageLooks = () =>
  fakePageLookModel.doGenerateCalls.map(({ prompt }) => {
    const parts = prompt.flatMap(({ role, content }) =>
      role === "user" ? content : []
    );
    return {
      text: parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n"),
      pictures: parts.filter((part) => part.type === "file").length,
    };
  });
