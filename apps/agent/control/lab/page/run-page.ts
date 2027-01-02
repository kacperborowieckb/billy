import type {
  LabJob,
  LabRunLink,
  LabStep,
  LabToolCall,
  OpenedLabRun,
  RunRequest,
} from "../../../src/lab/lab-run-schema.ts";
import type {
  LabGateDecision,
  OwnerResult,
} from "../../../src/lab/lab-values.ts";
import {
  costText,
  element,
  folded,
  foldedUntilOpened,
  localTime,
  markLine,
  paragraph,
  readableJson,
  textBlock,
  wordsOf,
} from "./dom.ts";
import { readFromLab } from "./lab-api.ts";
import { momentOfStep } from "./moment-of-step.ts";
import { marksOf, messageElement, momentElement } from "./moment-part.ts";
import type { SentMessage } from "./moment-part.ts";
import { runAddressOf, runQueryOf, tryAddressOf } from "./run-address.ts";
import type { RunPlace } from "./run-address.ts";

const gateTexts: Readonly<Record<LabGateDecision, string>> = {
  ran: "Ran",
  waits_for_owner: "Waited for the Owner",
  refused: "Refused",
  not_reached: "No decision",
};

const ownerResultTexts: Readonly<Record<OwnerResult, string>> = {
  sent: "The Owner got this:",
  not_sent: "This did not reach the Owner, or code could not confirm it:",
  nothing: "This run sent nothing to the Owner.",
};

const usageText = ({
  inputTokens,
  cachedInputTokens,
  outputTokens,
  costUsd,
}: LabStep["usage"]) =>
  `${inputTokens ?? "?"} input tokens (${cachedInputTokens ?? "?"} cached), ${outputTokens ?? "?"} output tokens, ${costText(costUsd)}`;

const toolCallElement = (call: LabToolCall) => {
  const { decision, reason, callClass, valueSources } = call.gate;
  return element(
    "div",
    {},
    element(
      "h3",
      {},
      `Tool call: ${call.name}${call.failed ? " (failed)" : ""}`
    ),
    paragraph(
      `Gate: ${gateTexts[decision]}. ${reason} Call class: ${callClass ?? "not kept"}.`
    ),
    ...valueSources.map(({ argument, role, source }) =>
      paragraph(`Value ${argument} (${role}): ${wordsOf(source)}`, "quiet")
    ),
    paragraph("Input", "quiet"),
    textBlock(readableJson(call.input)),
    paragraph("Result", "quiet"),
    textBlock(readableJson(call.output)),
    ...(call.scriptRun === null
      ? []
      : [folded("Script run", textBlock(readableJson(call.scriptRun)))])
  );
};

const requestElement = (request: RunRequest) => {
  switch (request.state) {
    case "kept": {
      return momentElement(request.moment);
    }
    case "not_kept": {
      return markLine(
        "No request is kept: this run made no model call, or it is from before Billy kept the requests of these calls."
      );
    }
    case "in_helper_calls": {
      return paragraph(
        'The model calls of this run are own runs. See "Runs of the same Event" above.'
      );
    }
    default: {
      return paragraph("Code did this run with no model call.", "quiet");
    }
  }
};

const requestOfStepElement = (
  { step }: LabStep,
  { request, steps }: OpenedLabRun
) =>
  step === 1 || request.state !== "kept"
    ? requestElement(request)
    : foldedUntilOpened(
        `Request of this step: the request of step 1 and the ${step === 2 ? "step" : `${step - 1} steps`} above`,
        () => momentElement(momentOfStep(request.moment, steps, step))
      );

const tryLinkOf = (
  { step }: LabStep,
  { request }: OpenedLabRun,
  place: RunPlace
) =>
  request.state === "kept"
    ? [
        element(
          "p",
          {},
          element(
            "a",
            { href: tryAddressOf(place, step) },
            "Try this Moment with other words, tools, or another model"
          )
        ),
      ]
    : [];

const writtenPartTypes: ReadonlySet<string> = new Set(["text", "reasoning"]);

const writtenMessagesOf = ({ response }: LabStep) =>
  (response.content ?? []).flatMap((message): SentMessage[] => {
    if (message.role !== "assistant") {
      return message.role === "user" ? [message] : [];
    }
    if (typeof message.content === "string") {
      return [message];
    }
    const content = message.content.filter(({ type }) =>
      writtenPartTypes.has(type)
    );
    return content.length === 0 ? [] : [{ ...message, content }];
  });

const writtenElements = (step: LabStep) => {
  const written = writtenMessagesOf(step);
  return [
    element("h3", {}, "Text of this step"),
    ...marksOf(step.response.marks),
    ...(written.length === 0 && step.response.content !== null
      ? [paragraph("No text.", "quiet")]
      : written.map(messageElement)),
  ];
};

const stepElement = (step: LabStep, opened: OpenedLabRun, place: RunPlace) =>
  element(
    "section",
    { className: "step" },
    element("h2", {}, `Model step ${step.step}`),
    requestOfStepElement(step, opened),
    ...tryLinkOf(step, opened, place),
    ...writtenElements(step),
    paragraph(usageText(step.usage), "quiet"),
    ...(step.toolCalls.length === 0
      ? [paragraph("No tool call.", "quiet")]
      : step.toolCalls.map(toolCallElement))
  );

const runLinkElement = (
  { id, name, recordedAt }: LabRunLink,
  place: RunPlace
) =>
  element(
    "li",
    {},
    id === place.runId
      ? element("strong", {}, `${name} (this run)`)
      : element("a", { href: runAddressOf({ ...place, runId: id }) }, name),
    ` ${localTime(recordedAt)}`
  );

const jobElement = (
  { jobId, origin, status, startedBy, runs }: LabJob,
  place: RunPlace
) =>
  element(
    "section",
    { className: "step" },
    element("h2", {}, `Background Job: ${wordsOf(status)}`),
    paragraph(`${jobId}, from ${wordsOf(origin)}`, "quiet"),
    element("h3", {}, "Started by"),
    startedBy.length === 0
      ? paragraph("The start left no run.", "quiet")
      : element(
          "ul",
          {},
          ...startedBy.map((link) => runLinkElement(link, place))
        ),
    element("h3", {}, "Job Turns and Parts"),
    runs.length === 0
      ? paragraph(
          "None yet, or a Forget or the retention period removed them.",
          "quiet"
        )
      : element("ul", {}, ...runs.map((link) => runLinkElement(link, place)))
  );

const sameEventElements = ({ sameEvent }: OpenedLabRun, place: RunPlace) =>
  sameEvent.length === 0
    ? []
    : [
        element("h2", {}, "Runs of the same Event"),
        element(
          "ul",
          {},
          ...sameEvent.map((link) => runLinkElement(link, place))
        ),
      ];

const ownerGotElements = ({
  result,
  text,
  emoji,
}: OpenedLabRun["ownerGot"]) => [
  paragraph(ownerResultTexts[result]),
  ...(emoji === null ? [] : [paragraph(`Reaction: ${emoji}`)]),
  ...(text === null || text === "" ? [] : [textBlock(text)]),
];

const backLinkOf = ({ ownerId }: RunPlace) =>
  ownerId === undefined
    ? element("a", { href: "#/runs" }, "All runs")
    : element("a", { href: "#/feedback" }, "All feedback");

const runElement = (opened: OpenedLabRun, place: RunPlace) => {
  const { run, steps, request, usage, modelLatencyMillis } = opened;
  return element(
    "article",
    {},
    element("p", {}, backLinkOf(place)),
    element("h1", {}, `${wordsOf(run.kind)}: ${wordsOf(run.outcome)}`),
    paragraph(
      `${localTime(run.recordedAt)}, ${run.id}${run.eventId === null ? "" : `, Event ${run.eventId}`}`
    ),
    ...(run.reason === null ? [] : [paragraph(`Reason: ${run.reason}`)]),
    ...(usage === null
      ? []
      : [
          paragraph(
            `Whole run: ${usageText(usage)}, ${((modelLatencyMillis ?? 0) / 1000).toFixed(1)} s`
          ),
        ]),
    element("h2", {}, "What started it"),
    paragraph(opened.startedBy),
    ...opened.wakes.map(({ subjectKind, subjectId, reason }) =>
      paragraph(`${wordsOf(subjectKind)} ${subjectId}: ${reason}`)
    ),
    ...opened.jobs.map((job) => jobElement(job, place)),
    ...sameEventElements(opened, place),
    ...(steps.length === 0 ? [requestElement(request)] : []),
    ...steps.map((step) => stepElement(step, opened, place)),
    ...(opened.error === null
      ? []
      : [element("h2", {}, "Error"), textBlock(opened.error)]),
    ...(opened.modelText === null
      ? []
      : [
          element("h2", {}, "Last text of the model"),
          opened.modelText === ""
            ? paragraph("The model wrote no text.", "quiet")
            : textBlock(opened.modelText),
        ]),
    element("h2", {}, "What the Owner got"),
    ...ownerGotElements(opened.ownerGot),
    element("h2", {}, "Records"),
    folded(
      `Details of the Trace: ${opened.details.length}`,
      ...opened.details.flatMap(({ name, value }) => [
        paragraph(name, "quiet"),
        textBlock(readableJson(value)),
      ])
    ),
    folded(
      `Journal Entries of the Event: ${opened.journal.length}`,
      ...opened.journal.flatMap(({ recordedAt, kind, fields }) => [
        paragraph(`${localTime(recordedAt)} ${kind}`, "quiet"),
        textBlock(readableJson(fields)),
      ])
    )
  );
};

export const openRunPage = async (place: RunPlace) =>
  runElement(
    await readFromLab<OpenedLabRun>("/api/run", runQueryOf(place)),
    place
  );
