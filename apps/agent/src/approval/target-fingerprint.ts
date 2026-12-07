import type { JSONValue } from "ai";
import { Effect, Option } from "effect";

import type { ToolFailed } from "../model-gateway/tool-failed.ts";
import { sha256Hex } from "../sha256-hex.ts";

export type TargetFingerprintOf = (
  input: unknown
) => Effect.Effect<Option.Option<string>, ToolFailed>;

export interface InputTargetFingerprint<Input> {
  readonly isInput: (value: unknown) => value is Input;
  readonly of: (
    input: Input
  ) => Effect.Effect<Option.Option<string>, ToolFailed>;
}

export const noTargetFingerprint: TargetFingerprintOf = () =>
  Effect.succeedNone;

export const targetFingerprintOfInput =
  <Input>(
    fingerprint: InputTargetFingerprint<Input> | undefined
  ): TargetFingerprintOf =>
  (input) =>
    fingerprint !== undefined && fingerprint.isInput(input)
      ? fingerprint.of(input)
      : Effect.succeedNone;

const isRecord = (
  value: JSONValue
): value is Readonly<Record<string, JSONValue>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const withSortedKeys = (value: JSONValue): JSONValue => {
  if (Array.isArray(value)) {
    return value.map(withSortedKeys);
  }
  if (!isRecord(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .flatMap((key) => {
        const item = value[key];
        return item === undefined ? [] : [[key, withSortedKeys(item)]];
      })
  );
};

export const fingerprintOfTargetState = (state: JSONValue) =>
  sha256Hex(JSON.stringify(withSortedKeys(state)));

export const fingerprintOfOptionalState = (state: JSONValue | undefined) =>
  state === undefined
    ? Effect.succeedNone
    : fingerprintOfTargetState(state).pipe(Effect.map(Option.some));
