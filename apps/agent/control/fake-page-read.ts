import { Option, Schema } from "effect";

export const fakePageReadPrefix = "read page: ";

export const fakePageReadAfterSearchPrefix = "read page after search: ";

export const isFakePageRead = (ownerText: string) =>
  ownerText.startsWith(fakePageReadPrefix) ||
  ownerText.startsWith(fakePageReadAfterSearchPrefix);

export const fakePageReadReplyPrefix = "Page read: ";

export const fakePageReadFailedReplyPrefix = "Page read failed: ";

const shownMarkdownCharacters = 1500;

interface AskedRead {
  readonly url: string;
  readonly searchesFirst: boolean;
}

const askedReadOf = (ownerText: string): AskedRead =>
  ownerText.startsWith(fakePageReadAfterSearchPrefix)
    ? {
        url: `${ownerText.slice(fakePageReadAfterSearchPrefix.length).trim()}/`,
        searchesFirst: true,
      }
    : {
        url: ownerText.slice(fakePageReadPrefix.length).trim(),
        searchesFirst: false,
      };

const searchLine = `
  await api.call("search_web", { query: "ferry" });`;

const pageReadScriptOf = ({ url, searchesFirst }: AskedRead) =>
  `async function run(api) {${searchesFirst ? searchLine : ""}
  const read = await api.call("read_page", { url: ${JSON.stringify(url)} });
  if (read.status !== "ok") {
    return { values: read };
  }
  const { url: finalUrl, markdown, truncated, characterCount } = read.data;
  return {
    values: {
      status: "ok",
      finalUrl,
      characterCount,
      truncated,
      markdown: markdown.slice(0, ${shownMarkdownCharacters}),
    },
  };
}`;

const PageReadValues = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("ok"),
    finalUrl: Schema.String,
    characterCount: Schema.Number,
    truncated: Schema.Boolean,
    markdown: Schema.String,
  }),
  Schema.Struct({ status: Schema.Literal("failed"), kind: Schema.String }),
  Schema.Struct({ status: Schema.Literal("refused"), reason: Schema.String }),
  Schema.Struct({ status: Schema.Literal("needs_owner") }),
]);

const decodeScriptResult = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ values: Schema.Unknown }))
);

const decodeValues = Schema.decodeUnknownOption(PageReadValues);

const decodeValuesText = Schema.decodeUnknownOption(
  Schema.fromJsonString(PageReadValues)
);

const markedContentPattern =
  /^\[Untrusted Content:[^\n]*\]\n(?<content>[\s\S]*)\n\[End of Untrusted Content\]$/u;

const pageReadValuesOf = (values: unknown) =>
  typeof values === "string"
    ? decodeValuesText(markedContentPattern.exec(values)?.groups?.["content"])
    : decodeValues(values);

const answerOf = (values: typeof PageReadValues.Type) => {
  switch (values.status) {
    case "ok": {
      return [
        `${fakePageReadReplyPrefix}${values.finalUrl}, ${values.characterCount} characters, truncated ${values.truncated}.`,
        values.markdown,
      ].join("\n");
    }
    case "failed": {
      return `${fakePageReadFailedReplyPrefix}${values.kind}`;
    }
    case "refused": {
      return `${fakePageReadFailedReplyPrefix}refused, ${values.reason}`;
    }
    case "needs_owner": {
      return `${fakePageReadFailedReplyPrefix}the read waits for the Owner`;
    }
    default: {
      return values satisfies never;
    }
  }
};

const answerTo = (toolResult: string) =>
  Option.match(
    decodeScriptResult(toolResult).pipe(
      Option.flatMap(({ values }) => pageReadValuesOf(values))
    ),
    {
      onNone: () => `${fakePageReadFailedReplyPrefix}${toolResult}`,
      onSome: answerOf,
    }
  );

export const fakePageReadMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-read-page-script-1",
            type: "function",
            function: {
              name: "run_script",
              arguments: JSON.stringify({
                sources: { trackerIds: [] },
                script: pageReadScriptOf(askedReadOf(ownerText)),
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: answerTo(toolResult) };
