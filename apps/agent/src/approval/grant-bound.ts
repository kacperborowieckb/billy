import { DateTime, Option, Predicate, Schema } from "effect";

import { localSpanOf, minutesInDay } from "./grant-time-span.ts";

const windowMarginMinutes = 60;

const ExactValueSchema = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.Boolean,
]);

export type ExactValue = typeof ExactValueSchema.Type;

const MinuteOfDaySchema = Schema.Int.pipe(
  Schema.check(Schema.isBetween({ minimum: 0, maximum: minutesInDay }))
);

const timeArgumentFields = {
  argument: Schema.String,
  end: Schema.String,
  zoneArgument: Schema.optionalKey(Schema.String),
};

export const GrantBoundSchema = Schema.TaggedUnion({
  ExactValues: {
    argument: Schema.String,
    label: Schema.String,
    itemField: Schema.optionalKey(Schema.String),
    values: Schema.Array(ExactValueSchema),
  },
  NumberRange: {
    argument: Schema.String,
    label: Schema.String,
    minimum: Schema.Number,
    maximum: Schema.Number,
  },
  Container: {
    argument: Schema.String,
    label: Schema.String,
    id: Schema.NullOr(Schema.String),
    name: Schema.optionalKey(Schema.String),
  },
  WeeklyTime: {
    ...timeArgumentFields,
    days: Schema.Array(
      Schema.Int.pipe(
        Schema.check(Schema.isBetween({ minimum: 0, maximum: 6 }))
      )
    ),
    fromMinute: MinuteOfDaySchema,
    toMinute: MinuteOfDaySchema,
  },
  TimeAhead: {
    ...timeArgumentFields,
    maxDays: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
  },
});

export type GrantBound = typeof GrantBoundSchema.Type;

export const GrantBoundsSchema = Schema.NonEmptyArray(GrantBoundSchema);

export type GrantBounds = typeof GrantBoundsSchema.Type;

const GrantBoundsJson = Schema.fromJsonString(GrantBoundsSchema);

export const encodeGrantBounds = Schema.encodeSync(GrantBoundsJson);

export const decodeGrantBounds = Schema.decodeUnknownOption(GrantBoundsJson);

export type DeclaredBound =
  | {
      readonly kind: "exactValues";
      readonly label: string;
      readonly itemField?: string;
    }
  | {
      readonly kind: "numberRange";
      readonly label: string;
    }
  | {
      readonly kind: "container";
      readonly label: string;
      readonly idFields?: readonly string[];
      readonly readParent?: true;
    }
  | {
      readonly kind: "timeWindow";
      readonly end: string;
      readonly timeZone?: string;
    };

export type ContainerIdOf = (
  argument: string,
  value: unknown
) => string | null | undefined;

export interface BoundContext {
  readonly zone: Option.Option<DateTime.TimeZone>;
  readonly now: DateTime.Utc;
  readonly containerIdOf?: ContainerIdOf;
}

const givenContainerIdOf: ContainerIdOf = (_argument, value) => {
  if (value === undefined) {
    return null;
  }
  return Predicate.isString(value) ? value : undefined;
};

type Arguments = Readonly<Record<string, unknown>>;

const itemsOf = (value: unknown): readonly unknown[] => {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
};

const isExactValue = Schema.is(ExactValueSchema);

const exactValueOfItem = (
  item: unknown,
  itemField: string | undefined
): Option.Option<ExactValue> => {
  if (itemField === undefined) {
    return isExactValue(item) ? Option.some(item) : Option.none();
  }
  if (!Predicate.isObject(item)) {
    return Option.none();
  }
  const keys = Object.keys(item);
  const field = (item as Readonly<Record<string, unknown>>)[itemField];
  return keys.length === 1 && keys[0] === itemField && isExactValue(field)
    ? Option.some(field)
    : Option.none();
};

const exactValuesOf = (
  value: unknown,
  itemField: string | undefined
): Option.Option<readonly ExactValue[]> =>
  Option.all(itemsOf(value).map((item) => exactValueOfItem(item, itemField)));

const isInsideExactValues = (
  { values, itemField }: Extract<GrantBound, { readonly _tag: "ExactValues" }>,
  value: unknown
) =>
  Option.exists(exactValuesOf(value, itemField), (given) =>
    given.every((item) => values.includes(item))
  );

export const isInsideBound = (
  bound: GrantBound,
  args: Arguments,
  { zone, now, containerIdOf = givenContainerIdOf }: BoundContext
): boolean => {
  const value = args[bound.argument];
  switch (bound._tag) {
    case "ExactValues": {
      return isInsideExactValues(bound, value);
    }
    case "NumberRange": {
      return (
        typeof value === "number" &&
        value >= bound.minimum &&
        value <= bound.maximum
      );
    }
    case "Container": {
      const id = containerIdOf(bound.argument, value);
      return id !== undefined && id === bound.id;
    }
    case "WeeklyTime": {
      return Option.exists(
        localSpanOf(args, bound, zone),
        (span) =>
          bound.days.includes(span.weekday) &&
          span.startMinute >= bound.fromMinute &&
          span.endMinute <= bound.toMinute
      );
    }
    case "TimeAhead": {
      const latest = DateTime.add(now, { days: bound.maxDays });
      return Option.exists(
        localSpanOf(args, bound, zone),
        (span) =>
          !DateTime.isLessThan(span.start, now) &&
          !DateTime.isGreaterThan(span.end, latest)
      );
    }
    default: {
      return bound satisfies never;
    }
  }
};

export const isInsideBounds = (
  bounds: readonly GrantBound[],
  args: Arguments,
  context: BoundContext
) => bounds.every((bound) => isInsideBound(bound, args, context));

const absentBound = (argument: string, label: string): GrantBound => ({
  _tag: "ExactValues",
  argument,
  label,
  values: [],
});

const exactBoundOf = (
  argument: string,
  {
    label,
    itemField,
  }: { readonly label: string; readonly itemField?: string | undefined },
  value: unknown
): Option.Option<GrantBound> =>
  exactValuesOf(value, itemField).pipe(
    Option.map((values): GrantBound => ({
      _tag: "ExactValues",
      argument,
      label,
      ...(itemField === undefined ? {} : { itemField }),
      values: [...new Set(values)],
    }))
  );

interface DeclaredArgument {
  readonly argument: string;
  readonly declared: DeclaredBound;
}

const offeredBoundOf = (
  { argument, declared }: DeclaredArgument,
  args: Arguments,
  context: BoundContext
): Option.Option<GrantBound> => {
  const value = args[argument];
  switch (declared.kind) {
    case "exactValues": {
      return exactBoundOf(argument, declared, value);
    }
    case "numberRange": {
      if (value === undefined) {
        return Option.some(absentBound(argument, declared.label));
      }
      return typeof value === "number" && Number.isFinite(value)
        ? Option.some({
            _tag: "NumberRange",
            argument,
            label: declared.label,
            minimum: value,
            maximum: value,
          })
        : Option.none();
    }
    case "container": {
      const id = (context.containerIdOf ?? givenContainerIdOf)(argument, value);
      return id === undefined
        ? Option.none()
        : Option.some({
            _tag: "Container",
            argument,
            label: declared.label,
            id,
          });
    }
    case "timeWindow": {
      const timeArguments = {
        argument,
        end: declared.end,
        ...(declared.timeZone === undefined
          ? {}
          : { zoneArgument: declared.timeZone }),
      };
      return localSpanOf(args, timeArguments, context.zone).pipe(
        Option.map((span): GrantBound => ({
          _tag: "WeeklyTime",
          ...timeArguments,
          days: [span.weekday],
          fromMinute: Math.max(0, span.startMinute - windowMarginMinutes),
          toMinute: Math.min(
            minutesInDay,
            span.endMinute + windowMarginMinutes
          ),
        }))
      );
    }
    default: {
      return declared satisfies never;
    }
  }
};

export const offeredBoundsOf = (
  declared: Readonly<Record<string, DeclaredBound>>,
  args: Arguments,
  context: BoundContext
): Option.Option<GrantBounds> =>
  Option.gen(function* offeredBounds() {
    const bounds: GrantBound[] = [];
    for (const [argument, declaration] of Object.entries(declared)) {
      bounds.push(
        yield* offeredBoundOf(
          { argument, declared: declaration },
          args,
          context
        )
      );
    }
    const [first, ...rest] = bounds;
    return first === undefined ? yield* Option.none() : [first, ...rest];
  });

export const boundArgumentsOf = (
  declared: Readonly<Record<string, DeclaredBound>>
): ReadonlySet<string> =>
  new Set(
    Object.entries(declared).flatMap(([argument, declaration]) => [
      argument,
      ...(declaration.kind === "timeWindow"
        ? [
            declaration.end,
            ...(declaration.timeZone === undefined
              ? []
              : [declaration.timeZone]),
          ]
        : []),
    ])
  );

const boundMatchesDeclaration = (
  bound: GrantBound,
  argument: string,
  declared: DeclaredBound
) => {
  if (bound.argument !== argument) {
    return false;
  }
  if (declared.kind !== "timeWindow") {
    return true;
  }
  return (
    (bound._tag === "WeeklyTime" || bound._tag === "TimeAhead") &&
    bound.end === declared.end &&
    bound.zoneArgument === declared.timeZone
  );
};

export const boundsHoldEachDeclared = (
  declared: Readonly<Record<string, DeclaredBound>>,
  bounds: readonly GrantBound[]
) =>
  Object.entries(declared).every(([argument, declaration]) =>
    bounds.some((bound) =>
      boundMatchesDeclaration(bound, argument, declaration)
    )
  );
