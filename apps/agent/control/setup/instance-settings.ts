import { createHash } from "node:crypto";

import { Option, Schema } from "effect";

export type Values = Readonly<Record<string, unknown>>;

const routesVar = "MODEL_ROUTES";

const routePrefix = `${routesVar}.`;

const taskPrefix = `${routePrefix}tasks.`;

const isValues = (value: unknown): value is Values =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const withPrefix = (prefix: string, values: Values) =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [`${prefix}${name}`, value])
  );

const underPrefix = (prefix: string, values: Values) =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, value]) => [name.slice(prefix.length), value])
  );

const settingsOf = (vars: Values): Values => {
  const { [routesVar]: table, ...others } = vars;
  if (!isValues(table) || !isValues(table["tasks"])) {
    return vars;
  }
  const { tasks, ...routes } = table;
  return {
    ...others,
    ...withPrefix(routePrefix, routes),
    ...withPrefix(taskPrefix, tasks as Values),
  };
};

const varsOf = (settings: Values): Values => {
  const { tasks: _tasks, ...routes } = underPrefix(
    routePrefix,
    Object.fromEntries(
      Object.entries(settings).filter(([name]) => !name.startsWith(taskPrefix))
    )
  );
  return {
    [routesVar]: { ...routes, tasks: underPrefix(taskPrefix, settings) },
    ...Object.fromEntries(
      Object.entries(settings).filter(([name]) => !name.startsWith(routePrefix))
    ),
  };
};

const withSortedKeys = (_key: string, value: unknown) =>
  isValues(value)
    ? Object.fromEntries(
        Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1))
      )
    : value;

const textOf = (value: unknown) => JSON.stringify(value, withSortedKeys);

export const isSameValue = (one: unknown, other: unknown) =>
  textOf(one) === textOf(other);

const hashLength = 12;

const hashOf = (value: unknown) =>
  createHash("sha256")
    .update(textOf(value) ?? "")
    .digest("hex")
    .slice(0, hashLength);

export const setupRecordVar = "SETUP_RECORD";

const SetupRecordSchema = Schema.Struct({
  commit: Schema.optionalKey(Schema.String),
  settings: Schema.Record(Schema.String, Schema.String),
  chromeImage: Schema.optionalKey(Schema.String),
});

export type SetupRecord = typeof SetupRecordSchema.Type;

export const setupRecordOf = (
  committedVars: Values,
  commit: string | undefined
): SetupRecord => ({
  ...(commit === undefined ? {} : { commit }),
  settings: Object.fromEntries(
    Object.entries(settingsOf(committedVars)).map(([name, value]) => [
      name,
      hashOf(value),
    ])
  ),
});

export const readSetupRecord = (vars: Values) =>
  Option.getOrUndefined(
    Schema.decodeUnknownOption(SetupRecordSchema)(vars[setupRecordVar])
  );

export interface KeptSetting {
  readonly name: string;
  readonly isChangedByVersion: boolean;
}

export interface SettingSources {
  readonly running: Values;
  readonly shipped: Values;
  readonly committed: Values;
  readonly record: SetupRecord | undefined;
  readonly instanceVars: ReadonlySet<string>;
}

export const mergeSettings = ({
  running,
  shipped,
  committed,
  record,
  instanceVars,
}: SettingSources) => {
  const now = settingsOf(running);
  const next = settingsOf(shipped);
  const inCommit = settingsOf(committed);
  const recorded = record?.settings ?? {};
  const merged: Record<string, unknown> = { ...next };
  const kept: KeptSetting[] = [];
  const replacedByEdit: string[] = [];

  for (const [name, value] of Object.entries(now)) {
    const isEditedInClone = !isSameValue(next[name], inCommit[name]);
    const isOfOperator =
      recorded[name] !== hashOf(value) && !isSameValue(value, next[name]);
    if (instanceVars.has(name)) {
      merged[name] = value;
    } else if (isOfOperator && isEditedInClone) {
      replacedByEdit.push(name);
    } else if (isOfOperator) {
      merged[name] = value;
      kept.push({
        name,
        isChangedByVersion:
          recorded[name] !== undefined &&
          recorded[name] !== hashOf(inCommit[name]),
      });
    }
  }
  return { vars: varsOf(merged), kept, replacedByEdit };
};
