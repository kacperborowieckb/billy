import type {
  PlannedMoment,
  TriedRun,
  TryProgress,
  TrySide,
} from "../../../src/lab/try-schema.ts";
import {
  costText,
  element,
  folded,
  markLine,
  paragraph,
  readableJson,
  textBlock,
  wordsOf,
} from "./dom.ts";

const sideTitles: Readonly<Record<TrySide, string>> = {
  old: "Old: as sent",
  new: "New: with the Variant",
};

const outcomeMarks: Readonly<
  Record<Exclude<TriedRun["outcome"], "answered">, string>
> = {
  cut_off: "Cut off: the answer reached the output limit.",
  reached_call_limit:
    "No end: the model still loaded tools at the last call of the run.",
  failed: "Failed: this is not an answer.",
};

const pickedNamesOf = ({ steps }: TriedRun) =>
  steps.flatMap(({ toolCalls }) => toolCalls.map(({ name }) => name));

const totalOf = (runs: readonly TriedRun[], value: (run: TriedRun) => number) =>
  runs.reduce((total, run) => total + value(run), 0);

const totalsText = (runs: readonly TriedRun[]) =>
  `${runs.length} run${runs.length === 1 ? "" : "s"}, ${totalOf(runs, ({ inputTokens }) => inputTokens).toLocaleString()} input tokens (${totalOf(runs, ({ cachedInputTokens }) => cachedInputTokens).toLocaleString()} cached), ${totalOf(runs, ({ outputTokens }) => outputTokens).toLocaleString()} output tokens, ${costText(totalOf(runs, ({ costUsd }) => costUsd ?? 0))}`;

const runElement = (tried: TriedRun) =>
  element(
    "div",
    { className: "step" },
    element("h3", {}, `Run ${tried.run}`),
    ...(tried.outcome === "answered"
      ? []
      : [markLine(outcomeMarks[tried.outcome])]),
    ...(tried.error === null ? [] : [textBlock(tried.error)]),
    ...tried.steps.flatMap(({ text, reasoning, toolCalls }) => [
      ...(reasoning === "" ? [] : [folded("Reasoning", textBlock(reasoning))]),
      ...(text === "" ? [] : [textBlock(text)]),
      ...toolCalls.flatMap(({ name, input }) => [
        paragraph(`Picked ${name}`),
        textBlock(readableJson(input)),
      ]),
    ]),
    paragraph(
      `${tried.modelCalls} model call${tried.modelCalls === 1 ? "" : "s"}, ${tried.inputTokens.toLocaleString()} input tokens (${tried.cachedInputTokens.toLocaleString()} cached), ${tried.outputTokens.toLocaleString()} output tokens, ${tried.costUsd === null ? "cost not known" : costText(tried.costUsd)}`,
      "quiet"
    )
  );

const pickedToolsTable = (
  runs: Readonly<Record<TrySide, readonly TriedRun[]>>
) => {
  const names = [
    ...new Set([...runs.old, ...runs.new].flatMap(pickedNamesOf)),
  ].toSorted();
  const countText = (side: TrySide, name: string) =>
    `${runs[side].filter((run) => pickedNamesOf(run).includes(name)).length} of ${runs[side].length} runs`;
  return names.length === 0
    ? paragraph("No run picked a tool.", "quiet")
    : element(
        "table",
        {},
        element(
          "tr",
          {},
          ...["Tool", "Old", "New"].map((title) => element("th", {}, title))
        ),
        ...names.map((name) =>
          element(
            "tr",
            {},
            element("td", {}, name),
            element("td", {}, countText("old", name)),
            element("td", {}, countText("new", name))
          )
        )
      );
};

const momentResults = (name: string, runs: readonly TriedRun[]) => {
  const runsOf = (side: TrySide) =>
    runs
      .filter((run) => run.side === side)
      .toSorted((one, other) => one.run - other.run);
  const bySide = { old: runsOf("old"), new: runsOf("new") };
  const sideElement = (side: TrySide) =>
    element(
      "section",
      {},
      element("h3", {}, sideTitles[side]),
      paragraph(totalsText(bySide[side]), "quiet"),
      ...bySide[side].map(runElement)
    );
  return element(
    "section",
    {},
    element("h2", {}, name),
    pickedToolsTable(bySide),
    element(
      "div",
      { className: "sides" },
      sideElement("old"),
      sideElement("new")
    )
  );
};

export const resultsElement = (
  {
    state,
    problem,
    runs,
    plannedRuns,
    costUsd,
    runsWithUnknownCost,
  }: TryProgress,
  moments: readonly PlannedMoment[],
  isFake: boolean
) =>
  element(
    "section",
    {},
    element("h1", {}, `Try: ${wordsOf(state)}`),
    paragraph(
      `${runs.length} of ${plannedRuns} runs ended. ${isFake ? "The fake model costs nothing. At the prices of the model, its tokens cost" : "Real cost:"} ${costText(costUsd)}.`
    ),
    ...(runsWithUnknownCost === 0
      ? []
      : [
          markLine(
            `The cost of ${runsWithUnknownCost} run${runsWithUnknownCost === 1 ? "" : "s"} is not fully known, because a call failed or gave no tokens.`
          ),
        ]),
    ...(problem === null ? [] : [markLine(problem)]),
    ...moments.map(({ name }, index) =>
      momentResults(
        name,
        runs.filter(({ momentIndex }) => momentIndex === index)
      )
    )
  );
