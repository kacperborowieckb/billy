import { approvalButtonLabels } from "@repo/contracts/approval";
import type { ApprovalAnswer } from "@repo/contracts/approval";
import type {
  ClientMessageId,
  ShownApproval,
} from "@repo/contracts/transcript";

export interface PressAction {
  readonly answer: ApprovalAnswer;
  readonly choice?: number;
  readonly selection?: readonly number[];
}

export type PressProgress = "sent" | "stored" | "answered";

export interface TrackedPress {
  readonly pressId: ClientMessageId;
  readonly progress: PressProgress;
  readonly notice?: string;
}

export interface ApprovalPress extends TrackedPress {
  readonly itemId: string;
  readonly pendingApprovalId: string;
  readonly action: PressAction;
}

export interface UndoPress extends TrackedPress {
  readonly itemId: string;
  readonly receiptItemId: string;
}

export type UndoPresses = readonly UndoPress[];

export type NewUndoPress = Omit<UndoPress, "progress" | "notice">;

export const noUndoPresses: UndoPresses = [];

export const withUndoPress = (
  presses: UndoPresses,
  press: NewUndoPress
): UndoPresses => [...presses, { ...press, progress: "sent" }];

export const undoNoticeOf = (
  presses: UndoPresses,
  itemId: string
): string | undefined =>
  presses.findLast(
    (press) => press.itemId === itemId && press.notice !== undefined
  )?.notice;

export const isUndoPending = (presses: UndoPresses, receiptItemId: string) =>
  presses.some(
    (press) =>
      press.receiptItemId === receiptItemId && press.progress !== "answered"
  );

export type ApprovalPresses = readonly ApprovalPress[];

export type NewPress = Omit<ApprovalPress, "progress" | "notice">;

export const noPresses: ApprovalPresses = [];

export const withPress = (
  presses: ApprovalPresses,
  press: NewPress
): ApprovalPresses => [...presses, { ...press, progress: "sent" }];

export const withPressStored = <Press extends TrackedPress>(
  presses: readonly Press[],
  pressId: string
): readonly Press[] =>
  presses.map((press) =>
    press.pressId === pressId && press.progress === "sent"
      ? { ...press, progress: "stored" }
      : press
  );

export const withPressAnswered = <Press extends TrackedPress>(
  presses: readonly Press[],
  pressId: string,
  notice: string | undefined
): readonly Press[] =>
  presses.map((press) =>
    press.pressId === pressId
      ? {
          ...press,
          progress: "answered",
          ...(notice === undefined ? {} : { notice }),
        }
      : press
  );

export const unstoredPresses = <Press extends TrackedPress>(
  presses: readonly Press[]
) => presses.filter((press) => press.progress === "sent");

export type ApprovalButton =
  | {
      readonly _tag: "Answer";
      readonly label: string;
      readonly action: PressAction;
      readonly prominent: boolean;
    }
  | { readonly _tag: "Details"; readonly label: string };

const answerButton = (
  label: string,
  answer: ApprovalAnswer,
  prominent = false
): ApprovalButton => ({
  _tag: "Answer",
  label,
  action: { answer },
  prominent,
});

const choiceButtons = (choiceLabels: readonly string[]) =>
  choiceLabels.map((label, choice): ApprovalButton => ({
    _tag: "Answer",
    label,
    action: { answer: "choose", choice },
    prominent: choice === 0,
  }));

const detailsButton: ApprovalButton = {
  _tag: "Details",
  label: approvalButtonLabels.details,
};

export type UntickedLines = Readonly<Record<string, readonly number[]>>;

export const noUntickedLines: UntickedLines = {};

export const isLineTicked = (
  unticked: UntickedLines,
  pendingApprovalId: string,
  lineIndex: number
) => unticked[pendingApprovalId]?.includes(lineIndex) !== true;

export const withLineToggled = (
  unticked: UntickedLines,
  pendingApprovalId: string,
  lineIndex: number
): UntickedLines => {
  const lines = unticked[pendingApprovalId] ?? [];
  return {
    ...unticked,
    [pendingApprovalId]: lines.includes(lineIndex)
      ? lines.filter((line) => line !== lineIndex)
      : [...lines, lineIndex],
  };
};

const runButtonsOf = (
  { pendingApprovalId, batchLines }: ShownApproval,
  unticked: UntickedLines
): readonly ApprovalButton[] => {
  if (batchLines === undefined) {
    return [answerButton(approvalButtonLabels.approveAll, "approve", true)];
  }
  const selection = [...batchLines.keys()].filter((lineIndex) =>
    isLineTicked(unticked, pendingApprovalId, lineIndex)
  );
  if (selection.length === 0) {
    return [];
  }
  return [
    {
      _tag: "Answer",
      label: `${approvalButtonLabels.run} ${selection.length}`,
      action:
        selection.length === batchLines.length
          ? { answer: "approve" }
          : { answer: "approve", selection },
      prominent: true,
    },
  ];
};

export const buttonsOf = (
  approval: ShownApproval,
  unticked: UntickedLines = noUntickedLines
): readonly ApprovalButton[] => {
  if (approval.serverQuestion !== undefined) {
    return [
      ...choiceButtons(approval.serverQuestion.choiceLabels),
      answerButton(approvalButtonLabels.decline, "decline"),
    ];
  }
  if (approval.proposal !== undefined) {
    const { choiceLabels, offersReject, offersDetails } = approval.proposal;
    return [
      ...choiceButtons(choiceLabels),
      ...(offersReject
        ? [answerButton(approvalButtonLabels.reject, "reject")]
        : []),
      ...(offersDetails ? [detailsButton] : []),
    ];
  }
  if (approval.isBatch === true) {
    return [
      ...runButtonsOf(approval, unticked),
      answerButton(approvalButtonLabels.rejectAll, "reject"),
      detailsButton,
    ];
  }
  if (approval.answerLabels !== undefined) {
    return [
      answerButton(approval.answerLabels.approve, "approve", true),
      detailsButton,
      answerButton(approval.answerLabels.reject, "reject"),
    ];
  }
  return [
    answerButton(approvalButtonLabels.approve, "approve", true),
    answerButton(approvalButtonLabels.reject, "reject"),
    detailsButton,
    ...(approval.alwaysFor === undefined
      ? []
      : [
          answerButton(
            `${approvalButtonLabels.alwaysFor} ${approval.alwaysFor}`,
            "always"
          ),
        ]),
  ];
};

export const buttonKeyOf = (button: ApprovalButton) =>
  button._tag === "Details"
    ? "details"
    : `${button.action.answer}-${button.action.choice ?? ""}`;

export const approvalCardHeader = (
  approvals: readonly ShownApproval[]
): string | undefined => {
  if (approvals.every(({ answerLabels }) => answerLabels !== undefined)) {
    return;
  }
  const waitsFor = approvals.every(
    ({ serverQuestion }) => serverQuestion !== undefined
  )
    ? "your answer"
    : "your Approval";
  const isMany =
    approvals.length > 1 || approvals.some(({ isBatch }) => isBatch === true);
  return isMany ? `These wait for ${waitsFor}:` : `This waits for ${waitsFor}:`;
};

export const reviewerReasonLabel = "Why this asks: ";

export type ApprovalShownState =
  | { readonly _tag: "Open" }
  | { readonly _tag: "Pressed"; readonly notice?: string }
  | { readonly _tag: "Answered"; readonly status: string };

export const shownStateOf = (
  approval: ShownApproval,
  presses: ApprovalPresses
): ApprovalShownState => {
  if (approval.status !== undefined) {
    return { _tag: "Answered", status: approval.status };
  }
  const pressesOfApproval = presses.filter(
    (press) => press.pendingApprovalId === approval.pendingApprovalId
  );
  if (pressesOfApproval.length === 0) {
    return { _tag: "Open" };
  }
  const notice = pressesOfApproval.findLast(
    (press) => press.notice !== undefined
  )?.notice;
  return notice === undefined
    ? { _tag: "Pressed" }
    : { _tag: "Pressed", notice };
};
