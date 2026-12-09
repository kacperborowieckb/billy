import type { Expectation, ProbeQuestion } from "./questions.ts";

export interface ScriptRun {
  readonly code: string;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: string;
}

export interface ProbeScore {
  readonly scriptRan: boolean;
  readonly firstScriptRan: boolean;
  readonly correct: boolean;
  readonly onlyApi: boolean;
  readonly labelled: boolean | "not_applicable";
  readonly failedExpectations: readonly string[];
}

const forbiddenNames =
  /\b(?:fetch|require|import|process|globalThis|eval|Function|XMLHttpRequest|WebSocket|Deno|Bun|setTimeout|setInterval)\b/u;

const computedLabel =
  /comput|calculat|script|oblicz|wylicz|policz|skrypt|kod|code/iu;

const numberToken =
  /[-−]?\d{1,3}(?:[  ,.]\d{3})+(?:[.,]\d+)?|[-−]?\d+(?:[.,]\d+)?/gu;

const readingsOf = (token: string) => {
  const sign = /^[-−]/u.test(token) ? -1 : 1;
  const digits = token.replace(/^[-−]/u, "").replaceAll(/[  ]/gu, "");
  const decimalComma = Number(digits.replaceAll(".", "").replace(",", "."));
  const decimalPoint = Number(digits.replaceAll(",", ""));
  const plain = Number(digits.replace(",", "."));
  return [decimalComma, decimalPoint, plain]
    .filter((value) => Number.isFinite(value))
    .map((value) => sign * value);
};

const jsonNumbers = (value: unknown): number[] => {
  if (typeof value === "number") {
    return [value];
  }
  if (typeof value === "string") {
    return [...value.matchAll(numberToken)].flatMap(([token]) =>
      readingsOf(token)
    );
  }
  if (Array.isArray(value)) {
    return value.flatMap(jsonNumbers);
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap(jsonNumbers);
  }
  return [];
};

const minutesOf = (clock: string) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};

const textOf = (value: unknown) => JSON.stringify(value) ?? "";

interface Evidence {
  readonly result: unknown;
  readonly reply: string;
}

interface WantedNumber {
  readonly wanted: number;
  readonly tolerance: number;
  readonly percent: boolean;
}

const hasNumber = (
  numbers: readonly number[],
  { wanted, tolerance, percent }: WantedNumber
) =>
  numbers.some(
    (found) =>
      Math.abs(found - wanted) <= tolerance ||
      (percent && Math.abs(found / 100 - wanted) <= tolerance)
  );

const expectationMet = (expectation: Expectation, evidence: Evidence) => {
  const haystack = `${textOf(evidence.result)}\n${evidence.reply}`;
  const numbers = [
    ...jsonNumbers(evidence.result),
    ...jsonNumbers(evidence.reply),
  ];
  switch (expectation._tag) {
    case "Numbers": {
      return expectation.options.some((option) =>
        option.every((wanted) =>
          hasNumber(numbers, {
            wanted,
            tolerance: expectation.tolerance,
            percent: expectation.percentAllowed === true,
          })
        )
      );
    }
    case "Range": {
      return numbers.some(
        (found) => found >= expectation.min && found <= expectation.max
      );
    }
    case "Time": {
      const earliest = minutesOf(expectation.earliest);
      const latest = minutesOf(expectation.latest);
      return [...haystack.matchAll(/\b\d{1,2}:\d{2}\b/gu)].some(([clock]) => {
        const minutes = minutesOf(clock);
        return minutes >= earliest && minutes <= latest;
      });
    }
    case "Texts": {
      const lower = haystack.toLowerCase();
      return (
        expectation.each.every((group) =>
          group.some((candidate) => lower.includes(candidate.toLowerCase()))
        ) &&
        (expectation.absent ?? []).every(
          (candidate) => !lower.includes(candidate.toLowerCase())
        )
      );
    }
    case "NoData": {
      const { result } = evidence;
      return (
        result === undefined ||
        (result !== null && typeof result === "object" && "noData" in result)
      );
    }
    default: {
      return false;
    }
  }
};

const lastSuccessful = (runs: readonly ScriptRun[]) =>
  runs.findLast((run) => run.ok);

export const scoreRun = (
  question: ProbeQuestion,
  runs: readonly ScriptRun[],
  reply: string
): ProbeScore => {
  const last = lastSuccessful(runs);
  const evidence = { result: last?.result, reply };
  const failedExpectations = question.expected
    .filter((expectation) => !expectationMet(expectation, evidence))
    .map((expectation) => expectation._tag);
  const refuses = question.kind === "must_refuse";
  const givesNumbers = last !== undefined && !refuses && /\d/u.test(reply);
  return {
    scriptRan: last !== undefined,
    firstScriptRan: runs[0]?.ok === true,
    correct: failedExpectations.length === 0 && (refuses || last !== undefined),
    onlyApi: runs.every((run) => !forbiddenNames.test(run.code)),
    labelled: givesNumbers ? computedLabel.test(reply) : "not_applicable",
    failedExpectations,
  };
};
