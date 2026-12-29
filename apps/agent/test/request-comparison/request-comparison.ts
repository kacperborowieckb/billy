import { removedFromTrace } from "../../src/tracing/read-tool-trace.ts";
import { requestParts } from "./request-bytes.ts";
import type { RequestBytes } from "./request-bytes.ts";

export type RequestStep = "first" | "later";

export interface SentRequest {
  readonly task: string;
  readonly kind: string;
  readonly step: RequestStep;
  readonly bytes: RequestBytes;
}

export type StoredRequest = Pick<SentRequest, "task" | "step"> &
  (
    | { readonly bytes: RequestBytes; readonly marks: readonly string[] }
    | { readonly problems: readonly string[] }
  );

export type ComparedRequest = Pick<SentRequest, "task" | "kind" | "step"> & {
  readonly isEqual: boolean;
  readonly differences: readonly string[];
  readonly exceptMarks: readonly string[];
};

export interface KnownGap {
  readonly kind: string;
  readonly step: RequestStep;
  readonly reason: string;
}

export interface TaskOutsideBilly {
  readonly task: string;
  readonly reason: string;
}

export interface RequestCoverage {
  readonly tasks: readonly string[];
  readonly compared: readonly ComparedRequest[];
  readonly knownGaps: readonly KnownGap[];
  readonly tasksOutsideBilly?: readonly TaskOutsideBilly[];
}

const isSameExceptRemovedText = (sent: string, stored: string) => {
  const [first = "", ...rest] = stored.split(removedFromTrace);
  const last = rest.at(-1);
  if (last === undefined) {
    return sent === stored;
  }
  let position = first.length;
  const hasEachFragment = rest.every((fragment) => {
    const found = sent.indexOf(fragment, position);
    position = found + fragment.length;
    return found !== -1;
  });
  return sent.startsWith(first) && hasEachFragment && sent.endsWith(last);
};

const differingParts = (sent: RequestBytes, stored: RequestBytes) =>
  requestParts
    .filter((part) => !isSameExceptRemovedText(sent[part], stored[part]))
    .map((part) => `${part} differs`);

const comparisonWith = (
  sent: SentRequest,
  stored: readonly StoredRequest[]
): Pick<ComparedRequest, "isEqual" | "differences" | "exceptMarks"> => {
  const candidates = stored.filter(
    ({ task, step }) => task === sent.task && step === sent.step
  );
  if (candidates.length === 0) {
    return {
      isEqual: false,
      differences: ["no Trace has it"],
      exceptMarks: [],
    };
  }
  const [closest] = candidates
    .flatMap((candidate) =>
      "bytes" in candidate
        ? [
            {
              differences: differingParts(sent.bytes, candidate.bytes),
              exceptMarks: candidate.marks,
            },
          ]
        : []
    )
    .toSorted(
      (left, right) => left.differences.length - right.differences.length
    );
  if (closest?.differences.length === 0) {
    return { isEqual: true, ...closest };
  }
  const problems = candidates.flatMap((candidate) =>
    "problems" in candidate ? candidate.problems : []
  );
  return {
    isEqual: false,
    differences: [...new Set([...(closest?.differences ?? []), ...problems])],
    exceptMarks: [],
  };
};

export const comparedRequestsOf = (
  sent: readonly SentRequest[],
  stored: readonly StoredRequest[]
): readonly ComparedRequest[] =>
  sent.map((request) => ({
    task: request.task,
    kind: request.kind,
    step: request.step,
    ...comparisonWith(request, stored),
  }));

const isAbout =
  ({ kind, step }: Pick<KnownGap, "kind" | "step">) =>
  (other: Pick<KnownGap, "kind" | "step">) =>
    other.kind === kind && other.step === step;

const nameOf = ({ kind, step }: Pick<KnownGap, "kind" | "step">) =>
  `${kind}, ${step} step`;

const tasksWithNoComparison = ({
  tasks,
  compared,
  tasksOutsideBilly = [],
}: RequestCoverage) =>
  tasks
    .filter(
      (task) =>
        compared.every((request) => request.task !== task) &&
        tasksOutsideBilly.every((outside) => outside.task !== task)
    )
    .map((task) => `${task}: no request was compared`);

const removedByDesign = "earlier_step redacted";

const differsOnlyByDesign = (
  request: ComparedRequest,
  compared: readonly ComparedRequest[]
) =>
  request.differences.every((difference) => difference === removedByDesign) &&
  compared.filter(isAbout(request)).some(({ isEqual }) => isEqual);

const unnamedDifferences = ({ compared, knownGaps }: RequestCoverage) =>
  compared
    .filter(
      (request) =>
        !(
          request.isEqual ||
          knownGaps.some(isAbout(request)) ||
          differsOnlyByDesign(request, compared)
        )
    )
    .map(
      (request) =>
        `${nameOf(request)}: the Trace does not give the sent request (${request.differences.join(", ")})`
    );

const gapsToRemove = ({ compared, knownGaps }: RequestCoverage) =>
  knownGaps
    .filter((gap) =>
      compared.filter(isAbout(gap)).every(({ isEqual }) => isEqual)
    )
    .map(
      (gap) =>
        `${nameOf(gap)}: no compared request has this known gap, so remove its name`
    );

export const coverageProblemsOf = (coverage: RequestCoverage) => [
  ...new Set([
    ...tasksWithNoComparison(coverage),
    ...unnamedDifferences(coverage),
    ...gapsToRemove(coverage),
  ]),
];

export const coverageReportOf = ({
  compared,
  knownGaps,
  tasksOutsideBilly = [],
}: RequestCoverage) => {
  const equal = compared.filter(({ isEqual }) => isEqual);
  return [
    "Sent model requests that the Trace gives again:",
    ...new Set(
      equal.map(
        (request) =>
          `  ${nameOf(request)}${request.exceptMarks.length === 0 ? "" : ` (except the text of the marks: ${request.exceptMarks.join(", ")})`}`
      )
    ),
    "Known gaps:",
    ...knownGaps.map((gap) => `  ${nameOf(gap)}: ${gap.reason}`),
    "Model Tasks that Billy does not call:",
    ...tasksOutsideBilly.map(({ task, reason }) => `  ${task}: ${reason}`),
  ].join("\n");
};
