import { Result, Schema } from "effect";

import {
  clockTimeFoundInWords,
  numberFoundInWords,
  numbersInWords,
  textFoundInWords,
} from "../routine/owner-words.ts";
import type { DeclaredBound, ExactValue, GrantBound } from "./grant-bound.ts";
import { minutesInDay } from "./grant-time-span.ts";
import {
  daysNamedInWords,
  dayNumberOf,
  weekdayNames,
} from "./weekday-words.ts";

const maxRequestedValues = 20;
const maxRequestedText = 200;

const RequestedTextSchema = Schema.String.pipe(
  Schema.check(Schema.isMinLength(1), Schema.isMaxLength(maxRequestedText))
);

const ClockSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/u))
);

export const RequestedBoundSchema = Schema.Union([
  Schema.Struct({
    values: Schema.Array(
      Schema.Union([RequestedTextSchema, Schema.Finite, Schema.Boolean])
    ).pipe(Schema.check(Schema.isMaxLength(maxRequestedValues))),
  }),
  Schema.Struct({ minimum: Schema.Finite, maximum: Schema.Finite }),
  Schema.Struct({ name: RequestedTextSchema }),
  Schema.Struct({
    days: Schema.NonEmptyArray(Schema.Literals(weekdayNames)),
    from: ClockSchema,
    to: ClockSchema,
  }),
  Schema.Struct({
    daysAhead: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
  }),
]);

export type RequestedBound = typeof RequestedBoundSchema.Type;

export type RequestedBounds = Readonly<Record<string, RequestedBound>>;

export interface ContainerName {
  readonly argument: string;
  readonly label: string;
  readonly name: string;
}

export type CheckedBound =
  | { readonly _tag: "Bound"; readonly bound: GrantBound }
  | { readonly _tag: "ContainerName"; readonly container: ContainerName };

type Checked = Result.Result<CheckedBound, string>;

const bound = (value: GrantBound): Checked =>
  Result.succeed({ _tag: "Bound", bound: value });

const notInWords = (what: string) =>
  Result.fail(
    `${what} is not in the words that the Owner wrote in this request`
  );

const wrongShape = (argument: string, shape: string) =>
  Result.fail(`${argument} needs ${shape}`);

const minuteOf = (clock: string) => {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return hour * 60 + minute;
};

const dayUnitStems = ["d"];

const weekUnitStems = ["w", "tyg"];

const hasUnit = (unitWord: string | undefined, stems: readonly string[]) =>
  unitWord !== undefined && stems.some((stem) => unitWord.startsWith(stem));

const daysAheadFound = (daysAhead: number, words: string) =>
  numbersInWords(words).some(
    ({ amount, unitWord }) =>
      (amount === daysAhead && hasUnit(unitWord, dayUnitStems)) ||
      (amount * 7 === daysAhead && hasUnit(unitWord, weekUnitStems))
  );

interface ArgumentRequest {
  readonly argument: string;
  readonly requested: RequestedBound | undefined;
  readonly words: string | undefined;
}

const isMissingFrom = (
  words: string | undefined,
  foundIn: (ownerWords: string) => boolean
) => words !== undefined && !foundIn(words);

const exactValueFound = (value: ExactValue) => (words: string) =>
  typeof value === "number"
    ? numberFoundInWords(value, words)
    : textFoundInWords(String(value), words);

const exactBoundOf = (
  { argument, requested, words }: ArgumentRequest,
  declared: Extract<DeclaredBound, { readonly kind: "exactValues" }>
): Checked => {
  if (requested !== undefined && !("values" in requested)) {
    return wrongShape(argument, "{ values }");
  }
  const values = [...new Set(requested?.values)];
  const missing = values.find((value) =>
    isMissingFrom(words, exactValueFound(value))
  );
  if (missing !== undefined) {
    return notInWords(`${declared.label} ${JSON.stringify(missing)}`);
  }
  return bound({
    _tag: "ExactValues",
    argument,
    label: declared.label,
    ...(declared.itemField === undefined
      ? {}
      : { itemField: declared.itemField }),
    values,
  });
};

const numberBoundOf = (
  { argument, requested, words }: ArgumentRequest,
  label: string
): Checked => {
  if (requested === undefined) {
    return bound({ _tag: "ExactValues", argument, label, values: [] });
  }
  if (!("minimum" in requested) || requested.minimum > requested.maximum) {
    return wrongShape(argument, "{ minimum, maximum } with minimum ≤ maximum");
  }
  const missing = [requested.minimum, requested.maximum].find((value) =>
    isMissingFrom(words, (ownerWords) => numberFoundInWords(value, ownerWords))
  );
  return missing === undefined
    ? bound({
        _tag: "NumberRange",
        argument,
        label,
        minimum: requested.minimum,
        maximum: requested.maximum,
      })
    : notInWords(`${label} ${missing}`);
};

const containerOf = (
  { argument, requested, words }: ArgumentRequest,
  label: string
): Checked => {
  if (requested === undefined) {
    return bound({ _tag: "Container", argument, label, id: null });
  }
  if (!("name" in requested)) {
    return wrongShape(argument, "{ name }");
  }
  return isMissingFrom(words, (ownerWords) =>
    textFoundInWords(requested.name, ownerWords)
  )
    ? notInWords(`${label} ${JSON.stringify(requested.name)}`)
    : Result.succeed({
        _tag: "ContainerName",
        container: { argument, label, name: requested.name },
      });
};

const timeBoundOf = (
  { argument, requested, words }: ArgumentRequest,
  declared: Extract<DeclaredBound, { readonly kind: "timeWindow" }>
): Checked => {
  const timeArguments = {
    argument,
    end: declared.end,
    ...(declared.timeZone === undefined
      ? {}
      : { zoneArgument: declared.timeZone }),
  };
  if (requested !== undefined && "daysAhead" in requested) {
    return isMissingFrom(words, (ownerWords) =>
      daysAheadFound(requested.daysAhead, ownerWords)
    )
      ? notInWords(`${requested.daysAhead} days ahead`)
      : bound({
          _tag: "TimeAhead",
          ...timeArguments,
          maxDays: requested.daysAhead,
        });
  }
  if (requested === undefined || !("days" in requested)) {
    return wrongShape(argument, "{ days, from, to } or { daysAhead }");
  }
  const fromMinute = minuteOf(requested.from);
  const toMinute = minuteOf(requested.to);
  if (fromMinute >= toMinute || toMinute > minutesInDay) {
    return wrongShape(argument, "from before to on the same day");
  }
  const missingDay = requested.days.find((day) =>
    isMissingFrom(words, (ownerWords) =>
      daysNamedInWords(ownerWords).has(dayNumberOf(day))
    )
  );
  if (missingDay !== undefined) {
    return notInWords(`The day ${missingDay}`);
  }
  const missingClock = [requested.from, requested.to].find((clock) =>
    isMissingFrom(
      words,
      (ownerWords) =>
        clockTimeFoundInWords(clock, ownerWords) ||
        (clock === "24:00" && clockTimeFoundInWords("00:00", ownerWords))
    )
  );
  if (missingClock !== undefined) {
    return notInWords(`The time ${missingClock}`);
  }
  return bound({
    _tag: "WeeklyTime",
    ...timeArguments,
    days: [...new Set(requested.days.map(dayNumberOf))].toSorted(
      (first, second) => first - second
    ),
    fromMinute,
    toMinute,
  });
};

const checkedBoundOf = (
  request: ArgumentRequest,
  declared: DeclaredBound
): Checked => {
  switch (declared.kind) {
    case "exactValues": {
      return exactBoundOf(request, declared);
    }
    case "numberRange": {
      return numberBoundOf(request, declared.label);
    }
    case "container": {
      return containerOf(request, declared.label);
    }
    case "timeWindow": {
      return timeBoundOf(request, declared);
    }
    default: {
      return declared satisfies never;
    }
  }
};

const unknownArgumentsOf = (
  declared: Readonly<Record<string, DeclaredBound>>,
  requested: RequestedBounds
) =>
  Object.keys(requested).filter(
    (argument) => !Object.hasOwn(declared, argument)
  );

const checkedEachOf = (
  declared: Readonly<Record<string, DeclaredBound>>,
  arguments_: readonly string[],
  request: Pick<ArgumentRequest, "words"> & {
    readonly requested: RequestedBounds;
  }
): Result.Result<readonly CheckedBound[], string> => {
  const unknown = unknownArgumentsOf(declared, request.requested);
  if (unknown.length > 0) {
    return Result.fail(
      `A Grant cannot bound ${unknown.join(", ")}. It can bound: ${Object.keys(declared).join(", ")}`
    );
  }
  const checked: CheckedBound[] = [];
  for (const argument of arguments_) {
    const declaration = declared[argument];
    if (declaration === undefined) {
      continue;
    }
    const result = checkedBoundOf(
      {
        argument,
        requested: request.requested[argument],
        words: request.words,
      },
      declaration
    );
    if (Result.isFailure(result)) {
      return Result.fail(result.failure);
    }
    checked.push(result.success);
  }
  return Result.succeed(checked);
};

export const checkedBoundsOf = (
  declared: Readonly<Record<string, DeclaredBound>>,
  requested: RequestedBounds,
  ownerWords: string
) =>
  checkedEachOf(declared, Object.keys(declared), {
    requested,
    words: ownerWords,
  });

export const confiningBoundsOf = (
  declared: Readonly<Record<string, DeclaredBound>>,
  requested: RequestedBounds
) =>
  checkedEachOf(declared, Object.keys(requested), {
    requested,
    words: undefined,
  });
