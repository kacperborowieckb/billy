import type { ShownUndoButton } from "@repo/contracts/transcript";
import { Option } from "effect";

import type { OwnWorkMode } from "../own-work/own-work-state.ts";
import { restOfLine, settledSendLineOf } from "../receipt/queued-send-line.ts";
import type { SettledSendState } from "../receipt/queued-send-line.ts";

export interface UndoOffer {
  readonly receiptItemId: string;
  readonly lines: readonly string[];
  readonly buttonTarget?: string;
  readonly partOfLine?: string;
}

export interface ShownUndoOffer extends UndoOffer {
  readonly undone?: true;
  readonly jobEnded?: true;
  readonly keepGoingAnswered?: true;
  readonly watchStopped?: true;
  readonly keepWatchingAnswered?: true;
  readonly watchFailureAnswered?: true;
  readonly goalAnswered?: true;
  readonly ownWorkAnswered?: true;
  readonly sendSettledAs?: SettledSendState;
  readonly undoAfterSend?: true;
}

const donePrefix = "Done: ";

const buttonTargetLength = 40;

const grantOfferPrefix = "g";

export const grantOfferIdOf = (grantId: string) =>
  `${grantOfferPrefix}${grantId}`;

export const grantIdOfOfferId = (offerId: string): Option.Option<string> =>
  offerId.startsWith(grantOfferPrefix)
    ? Option.some(offerId.slice(grantOfferPrefix.length))
    : Option.none();

const queuedSendOfferPrefix = "o";

export const queuedSendOfferIdOf = (sendId: number) =>
  `${queuedSendOfferPrefix}${sendId}`;

export const sendIdOfOfferId = (offerId: string): Option.Option<number> => {
  const digits = offerId.slice(queuedSendOfferPrefix.length);
  return offerId.startsWith(queuedSendOfferPrefix) && /^\d+$/u.test(digits)
    ? Option.some(Number(digits))
    : Option.none();
};

const jobStopOfferPrefix = "j";

export const jobStopOfferIdOf = (jobId: string) =>
  `${jobStopOfferPrefix}${jobId}`;

export const jobIdOfOfferId = (offerId: string): Option.Option<string> =>
  offerId.startsWith(jobStopOfferPrefix)
    ? Option.some(offerId.slice(jobStopOfferPrefix.length))
    : Option.none();

export const jobStopOfferOf = (
  jobId: string,
  buttonTarget?: string
): UndoOffer => ({
  receiptItemId: jobStopOfferIdOf(jobId),
  lines: [],
  ...(buttonTarget === undefined ? {} : { buttonTarget }),
});

const showJobOfferPrefix = "b";

export const jobIdOfShowOfferId = (offerId: string): Option.Option<string> =>
  offerId.startsWith(showJobOfferPrefix)
    ? Option.some(offerId.slice(showJobOfferPrefix.length))
    : Option.none();

export const jobControlOffersOf = (
  jobId: string,
  buttonTarget?: string
): readonly UndoOffer[] => {
  const stop = jobStopOfferOf(jobId, buttonTarget);
  return [stop, { ...stop, receiptItemId: `${showJobOfferPrefix}${jobId}` }];
};

const keepGoingOfferPrefix = "k";

export const keepGoingOfferIdOf = (jobId: string) =>
  `${keepGoingOfferPrefix}${jobId}`;

export const jobIdOfKeepGoingOfferId = (
  offerId: string
): Option.Option<string> =>
  offerId.startsWith(keepGoingOfferPrefix)
    ? Option.some(offerId.slice(keepGoingOfferPrefix.length))
    : Option.none();

export const keepGoingOfferOf = (jobId: string): UndoOffer => ({
  receiptItemId: keepGoingOfferIdOf(jobId),
  lines: [],
});

const watchStopOfferPrefix = "x";

export const triggerIdOfStopOfferId = (
  offerId: string
): Option.Option<string> =>
  offerId.startsWith(watchStopOfferPrefix)
    ? Option.some(offerId.slice(watchStopOfferPrefix.length))
    : Option.none();

export const watchStopOfferOf = (triggerId: string): UndoOffer => ({
  receiptItemId: `${watchStopOfferPrefix}${triggerId}`,
  lines: [],
});

const keepWatchingOfferPrefix = "e";

export const triggerIdOfKeepWatchingOfferId = (
  offerId: string
): Option.Option<string> =>
  offerId.startsWith(keepWatchingOfferPrefix)
    ? Option.some(offerId.slice(keepWatchingOfferPrefix.length))
    : Option.none();

export const keepWatchingOfferOf = (triggerId: string): UndoOffer => ({
  receiptItemId: `${keepWatchingOfferPrefix}${triggerId}`,
  lines: [],
});

const fixWatchOfferPrefix = "f";

export const triggerIdOfFixOfferId = (offerId: string): Option.Option<string> =>
  offerId.startsWith(fixWatchOfferPrefix)
    ? Option.some(offerId.slice(fixWatchOfferPrefix.length))
    : Option.none();

export const fixWatchOfferOf = (triggerId: string): UndoOffer => ({
  receiptItemId: `${fixWatchOfferPrefix}${triggerId}`,
  lines: [],
});

const acknowledgeOfferPrefix = "n";

export const triggerIdOfAcknowledgeOfferId = (
  offerId: string
): Option.Option<string> =>
  offerId.startsWith(acknowledgeOfferPrefix)
    ? Option.some(offerId.slice(acknowledgeOfferPrefix.length))
    : Option.none();

export const acknowledgeOfferOf = (triggerId: string): UndoOffer => ({
  receiptItemId: `${acknowledgeOfferPrefix}${triggerId}`,
  lines: [],
});

const goalOfferOf = (
  prefix: string,
  id: string,
  buttonTarget?: string
): UndoOffer => ({
  receiptItemId: `${prefix}${id}`,
  lines: [],
  ...(buttonTarget === undefined ? {} : { buttonTarget }),
});

const idAfterPrefix = (prefix: string) => (offerId: string) =>
  offerId.startsWith(prefix)
    ? Option.some(offerId.slice(prefix.length))
    : Option.none<string>();

const goalStopOfferPrefix = "s";

export const goalPlanIdOfStopOfferId = idAfterPrefix(goalStopOfferPrefix);

export const goalStopOfferOf = (goalPlanId: string, goal: string) =>
  goalOfferOf(goalStopOfferPrefix, goalPlanId, goal);

const goalReachedOfferPrefix = "d";

export const questionIdOfReachedOfferId = idAfterPrefix(goalReachedOfferPrefix);

export const goalReachedOfferOf = (questionId: string) =>
  goalOfferOf(goalReachedOfferPrefix, questionId);

const keepGoalOfferPrefix = "c";

export const questionIdOfKeepGoalOfferId = idAfterPrefix(keepGoalOfferPrefix);

export const keepGoalOfferOf = (questionId: string) =>
  goalOfferOf(keepGoalOfferPrefix, questionId);

const showHelpOfferPrefix = "h";

export const helpIdOfShowOfferId = idAfterPrefix(showHelpOfferPrefix);

export const showHelpOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(showHelpOfferPrefix, helpId, goal);

const helpYesOfferPrefix = "y";

export const helpIdOfYesOfferId = idAfterPrefix(helpYesOfferPrefix);

export const helpYesOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(helpYesOfferPrefix, helpId, goal);

const helpNotNowOfferPrefix = "q";

export const helpIdOfNotNowOfferId = idAfterPrefix(helpNotNowOfferPrefix);

export const helpNotNowOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(helpNotNowOfferPrefix, helpId, goal);

const helpNoOfferPrefix = "z";

export const helpIdOfNoOfferId = idAfterPrefix(helpNoOfferPrefix);

export const helpNoOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(helpNoOfferPrefix, helpId, goal);

const addHelpEventOfferPrefix = "a";

export const helpIdOfAddEventOfferId = idAfterPrefix(addHelpEventOfferPrefix);

export const addHelpEventOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(addHelpEventOfferPrefix, helpId, goal);

const startSuggestedWatchOfferPrefix = "w";

export const helpIdOfStartWatchOfferId = idAfterPrefix(
  startSuggestedWatchOfferPrefix
);

export const startSuggestedWatchOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(startSuggestedWatchOfferPrefix, helpId, goal);

const watchDetailsOfferPrefix = "i";

export const helpIdOfWatchDetailsOfferId = idAfterPrefix(
  watchDetailsOfferPrefix
);

export const watchDetailsOfferOf = (helpId: string, goal: string) =>
  goalOfferOf(watchDetailsOfferPrefix, helpId, goal);

const ownWorkOfferPrefixes = {
  paused: "p",
  on: "r",
} as const satisfies Record<OwnWorkMode, string>;

export const ownWorkOfferOf = (
  mode: OwnWorkMode,
  offerId: string
): UndoOffer => ({
  receiptItemId: `${ownWorkOfferPrefixes[mode]}${offerId}`,
  lines: [],
});

export const ownWorkModeOfOfferId = (
  offerId: string
): Option.Option<OwnWorkMode> => {
  if (offerId.startsWith(ownWorkOfferPrefixes.paused)) {
    return Option.some("paused");
  }
  return offerId.startsWith(ownWorkOfferPrefixes.on)
    ? Option.some("on")
    : Option.none();
};

export const ownWorkButtonLabels = {
  paused: "Pause",
  on: "Resume",
} as const satisfies Record<OwnWorkMode, string>;

const startsSuggestedWatch = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfStartWatchOfferId(receiptItemId));

const showsWatchDetails = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfWatchDetailsOfferId(receiptItemId));

const showsHelp = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfShowOfferId(receiptItemId));

const showsJob = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(jobIdOfShowOfferId(receiptItemId));

const addsHelpEvent = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfAddEventOfferId(receiptItemId));

const saysYesToHelp = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfYesOfferId(receiptItemId));

const putsHelpOff = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfNotNowOfferId(receiptItemId));

const saysNoToHelp = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(helpIdOfNoOfferId(receiptItemId));

const stopsGoal = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(goalPlanIdOfStopOfferId(receiptItemId));

const saysGoalReached = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(questionIdOfReachedOfferId(receiptItemId));

const keepsGoal = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(questionIdOfKeepGoalOfferId(receiptItemId));

const fixesWatch = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(triggerIdOfFixOfferId(receiptItemId));

const acknowledges = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(triggerIdOfAcknowledgeOfferId(receiptItemId));

const stopsWatch = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(triggerIdOfStopOfferId(receiptItemId));

const keepsWatching = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(triggerIdOfKeepWatchingOfferId(receiptItemId));

const keepsJobGoing = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(jobIdOfKeepGoingOfferId(receiptItemId));

const revokesGrant = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(grantIdOfOfferId(receiptItemId));

const stopsJob = ({ receiptItemId }: UndoOffer) =>
  Option.isSome(jobIdOfOfferId(receiptItemId));

const targetOf = (line: string) =>
  line.startsWith(donePrefix) ? line.slice(donePrefix.length) : line;

export const undoneLineOf = (line: string) => `Undone: ${targetOf(line)}`;

export const revokedLineOf = (line: string) => `Revoked: ${line}`;

const settledLineOf = (offer: ShownUndoOffer, line: string) => {
  if (offer.sendSettledAs !== undefined && offer.undone === true) {
    return `Undone: ${restOfLine(line)}`;
  }
  if (offer.sendSettledAs !== undefined) {
    return settledSendLineOf(offer.sendSettledAs, line);
  }
  return revokesGrant(offer) ? revokedLineOf(line) : undoneLineOf(line);
};

export const isSettledOffer = (offer: ShownUndoOffer) =>
  offer.undone === true ||
  offer.jobEnded === true ||
  offer.keepGoingAnswered === true ||
  offer.watchStopped === true ||
  offer.keepWatchingAnswered === true ||
  offer.watchFailureAnswered === true ||
  offer.goalAnswered === true ||
  offer.ownWorkAnswered === true ||
  (offer.sendSettledAs !== undefined && offer.undoAfterSend !== true);

const showsSettledLine = (offer: ShownUndoOffer) =>
  isSettledOffer(offer) || offer.sendSettledAs !== undefined;

const shortened = (text: string) => {
  if (text.length <= buttonTargetLength) {
    return text;
  }
  const prefix = text.slice(0, buttonTargetLength);
  return `${prefix.isWellFormed() ? prefix : prefix.slice(0, -1)}...`;
};

const verbOf = (offer: UndoOffer) => {
  const ownWorkMode = ownWorkModeOfOfferId(offer.receiptItemId);
  if (Option.isSome(ownWorkMode)) {
    return ownWorkButtonLabels[ownWorkMode.value];
  }
  if (keepsWatching(offer)) {
    return "Keep watching";
  }
  if (fixesWatch(offer)) {
    return "Fix it";
  }
  if (acknowledges(offer)) {
    return "OK";
  }
  if (saysGoalReached(offer)) {
    return "Done";
  }
  if (showsHelp(offer) || showsJob(offer)) {
    return "Show me";
  }
  if (startsSuggestedWatch(offer)) {
    return "Start";
  }
  if (showsWatchDetails(offer)) {
    return "Details";
  }
  if (addsHelpEvent(offer)) {
    return "Add to calendar";
  }
  if (saysYesToHelp(offer)) {
    return "Yes";
  }
  if (putsHelpOff(offer)) {
    return "Not now";
  }
  if (saysNoToHelp(offer)) {
    return "No";
  }
  if (stopsJob(offer) || stopsWatch(offer) || stopsGoal(offer)) {
    return "Stop";
  }
  if (keepsJobGoing(offer) || keepsGoal(offer)) {
    return "Keep going";
  }
  return revokesGrant(offer) ? "Revoke" : "Undo";
};

const labelOf = (offer: UndoOffer, offers: readonly UndoOffer[]) => {
  const verb = verbOf(offer);
  const alike = offers.filter((other) => verbOf(other) === verb);
  return alike.length === 1
    ? verb
    : `${verb}: ${shortened(offer.buttonTarget ?? targetOf(offer.lines[0] ?? ""))}`;
};

export const undoButtonsOf = (
  offers: readonly ShownUndoOffer[]
): readonly ShownUndoButton[] =>
  offers.flatMap((offer) =>
    isSettledOffer(offer)
      ? []
      : [
          {
            receiptItemId: offer.receiptItemId,
            label: labelOf(offer, offers),
          },
        ]
  );

const lineWithSettledOffers = (
  line: string,
  offers: readonly ShownUndoOffer[]
) => {
  const settled = offers.filter(
    (offer) => showsSettledLine(offer) && offer.lines.includes(line)
  );
  const ofWholeLine = settled.findLast(
    ({ partOfLine }) => partOfLine === undefined
  );
  if (ofWholeLine !== undefined) {
    return settledLineOf(ofWholeLine, line);
  }
  let shown = line;
  for (const { partOfLine = "" } of settled) {
    shown = shown.replace(partOfLine, () => `${partOfLine} (undone)`);
  }
  return shown;
};

export const textWithUndoneLines = (
  text: string,
  offers: readonly ShownUndoOffer[]
) =>
  text
    .split("\n")
    .map((line) => lineWithSettledOffers(line, offers))
    .join("\n");
