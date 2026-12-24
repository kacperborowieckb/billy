import { Option } from "effect";

import type { AgentTool } from "../model-gateway/agent-tool.ts";
import type { ReceiptCase, ReceiptScope } from "./receipt.ts";
import {
  failedSentenceOf,
  queuedSentenceOf,
  ranSentenceOf,
  unconfirmedSentenceOf,
} from "./spoken-change.ts";
import type { SpokenChange, SpokenName } from "./spoken-change.ts";
import type { TargetLabel } from "./target-label.ts";
import type { ChangeWords } from "./tool-change.ts";
import { spokenChangeOfWords } from "./words-of-change.ts";

export interface ToldChange {
  readonly sentence: string;
  readonly sentenceWhenSent?: string;
  readonly names: readonly SpokenName[];
}

export interface ChangeToTell {
  readonly tool: AgentTool;
  readonly input: unknown;
  readonly callId: string;
  readonly itemCase: ReceiptCase;
  readonly words: ChangeWords;
  readonly label: TargetLabel;
  readonly spoken?: SpokenChange | undefined;
  readonly isServiceAddition: boolean;
}

type OutsideScope = Extract<
  ReceiptScope,
  { readonly _tag: "SavedOutsideAndNotDone" }
>;

const sentenceOf = ({
  itemCase,
  words,
  label,
  spoken: spokenOfItem,
}: ChangeToTell) => {
  const ran = spokenOfItem ?? label.spoken?.ran ?? spokenChangeOfWords[words];
  const notRun =
    label.spoken?.notRun ??
    (itemCase === "unconfirmed" ? label.spoken?.ran : undefined) ??
    spokenChangeOfWords[words];
  switch (itemCase) {
    case "saved":
    case "undone":
    case "done": {
      return { sentence: ranSentenceOf(ran), names: ran.names };
    }
    case "queued": {
      return {
        sentence: queuedSentenceOf(ran, label.sendsInSeconds ?? 0),
        sentenceWhenSent: ranSentenceOf(ran),
        names: ran.names,
      };
    }
    case "unconfirmed": {
      return { sentence: unconfirmedSentenceOf(notRun), names: [] };
    }
    case "not_done": {
      return { sentence: failedSentenceOf(notRun), names: [] };
    }
    default: {
      return itemCase satisfies never;
    }
  }
};

const canHoldOutsideValue = (
  { tool, input, callId }: ChangeToTell,
  { outsideCalls }: OutsideScope
) => outsideCalls.has(callId) || Option.isSome(tool.followUpOf(input));

const mustBeTold = (change: ChangeToTell, scope: OutsideScope) => {
  const isHousekeeping = change.tool.isHousekeeping(change.input);
  switch (change.itemCase) {
    case "undone": {
      return false;
    }
    case "unconfirmed":
    case "not_done": {
      return !isHousekeeping;
    }
    default: {
      return (
        change.isServiceAddition ||
        (canHoldOutsideValue(change, scope) &&
          (!isHousekeeping || scope.readOutsideText))
      );
    }
  }
};

const isSilentInJob = (
  { tool, input, itemCase }: ChangeToTell,
  readOutsideText: boolean
) =>
  tool.isHousekeeping(input) &&
  (!readOutsideText || itemCase === "not_done" || itemCase === "unconfirmed");

export const toldChangeOf = (
  change: ChangeToTell,
  scope: ReceiptScope
): ToldChange | undefined => {
  if (scope._tag === "EveryChange") {
    return { ...sentenceOf(change), names: [] };
  }
  if (scope._tag === "ChangesOfJob") {
    return isSilentInJob(change, scope.readOutsideText)
      ? undefined
      : sentenceOf(change);
  }
  return mustBeTold(change, scope) ? sentenceOf(change) : undefined;
};
