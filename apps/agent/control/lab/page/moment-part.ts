import type { Moment } from "../../../src/lab/lab-run-schema.ts";
import type { MessageSection, PartMark } from "../../../src/lab/lab-values.ts";
import {
  element,
  folded,
  markLine,
  readableJson,
  textBlock,
  unfolded,
} from "./dom.ts";

export type SentMessage = NonNullable<
  Moment["messages"][number]["content"]
>[number];

type SentTool = NonNullable<Moment["toolDefinitions"]["content"]>[number];

export const partMarkTexts: Readonly<Record<PartMark, string>> = {
  missing: "Missing: the Instance no longer has this part.",
  changed:
    "Changed since the run: the stored part is not the one that the model got, so the Lab does not show it.",
  removed_by_forget: "Removed: a Forget removed this part.",
  redacted:
    "Not exact: code removed a secret, a Contact Detail, or a text from the web from this part.",
  not_kept: "Not kept: the Trace of this kind of run does not have this part.",
  copy_not_checked:
    "Copy: the Trace keeps no hash of this part, so the Lab cannot check that it is exact.",
  thinking_left_out:
    "Not exact: this run is from before 2026-12-11, and its request had the thinking of earlier runs. It is left out here.",
  file_left_out:
    "Not exact: a file or a picture was in this part. The Trace keeps only its type, size, and hash.",
};

const sectionTitles: Readonly<Record<MessageSection, string>> = {
  owner_context: "Owner Context Block",
  conversation_rows: "Earlier conversation",
  tail: "New in this run",
  all_messages: "Messages",
  earlier_step: "Earlier step of this run",
};

export const marksOf = (marks: readonly PartMark[]) =>
  marks.map((mark) => markLine(partMarkTexts[mark]));

const partText = (part: Exclude<SentMessage["content"], string>[number]) =>
  part.type === "text" || part.type === "reasoning"
    ? part.text
    : readableJson(JSON.stringify(part));

export const messageElement = ({ role, content }: SentMessage) =>
  element(
    "div",
    {},
    element("h3", {}, role),
    ...(typeof content === "string"
      ? [textBlock(content)]
      : content.map((part) =>
          element(
            "div",
            {},
            element("span", { className: "quiet" }, part.type),
            textBlock(partText(part))
          )
        ))
  );

const toolElement = ({ name, description, inputSchema, deferred }: SentTool) =>
  folded(
    `${name}${deferred === true ? " (loads on demand)" : ""}`,
    textBlock(description),
    textBlock(JSON.stringify(inputSchema, undefined, 2))
  );

const countText = (count: number, noun: string) =>
  `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

const sectionElement = ({
  section,
  content,
  marks,
}: Moment["messages"][number]) =>
  (section === "tail" || content === null ? unfolded : folded)(
    `${sectionTitles[section]}: ${content === null ? "not shown" : countText(content.length, "message")}${marks.length === 0 ? "" : " (marked)"}`,
    ...marksOf(marks),
    ...(content ?? []).map(messageElement)
  );

export const isExactMoment = ({ system, toolDefinitions, messages }: Moment) =>
  [system, toolDefinitions, ...messages].every(
    ({ marks }) => marks.length === 0
  );

export const momentElement = (moment: Moment) => {
  const {
    system,
    toolDefinitions,
    messages,
    modelId,
    reasoningEffort,
    maxOutputTokens,
  } = moment;
  return element(
    "section",
    {},
    element("h3", {}, "Request to the model"),
    isExactMoment(moment)
      ? element(
          "p",
          { className: "quiet" },
          "Exact: each part has the hash of the sent one."
        )
      : markLine("Not exact: at least one part below has a mark."),
    element(
      "p",
      {},
      `Model ${modelId}, reasoning effort ${reasoningEffort ?? "not kept"}${maxOutputTokens === undefined ? "" : `, at most ${maxOutputTokens} output tokens`}`
    ),
    (system.content === null ? unfolded : folded)(
      `System text: ${system.content === null ? "not shown" : countText(system.content.length, "character")}${system.marks.length === 0 ? "" : " (marked)"}`,
      ...marksOf(system.marks),
      ...(system.content === null ? [] : [textBlock(system.content)])
    ),
    (toolDefinitions.content === null ? unfolded : folded)(
      `Tools: ${toolDefinitions.content === null ? "not shown" : countText(toolDefinitions.content.length, "tool")}${toolDefinitions.marks.length === 0 ? "" : " (marked)"}`,
      ...marksOf(toolDefinitions.marks),
      ...(toolDefinitions.content ?? []).map(toolElement)
    ),
    ...messages.map(sectionElement)
  );
};
