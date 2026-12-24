import {
  maxServerQuestionStatusLength,
  maxStatusLength,
} from "../../approval/approval-status.ts";
import {
  alwaysForLabel,
  codeButtonLabels,
} from "../../approval/code-button-labels.ts";
import type {
  ApprovalRequest,
  ShownApproval,
  ShownProposal,
  ShownServerQuestion,
} from "../channel.ts";
import {
  approvalCallbackData,
  choiceCallbackData,
  declineCallbackData,
  detailsCallbackData,
} from "./approval-callback-data.ts";
import { batchBlockOf, editedBatchBlockOf } from "./batch-keyboard.ts";
import { approvalTextLimit, telegramParts } from "./telegram-text.ts";

export type InlineKeyboardButton =
  | { readonly text: string; readonly callback_data: string }
  | {
      readonly text: string;
      readonly login_url: { readonly url: string };
    }
  | {
      readonly text: string;
      readonly web_app: { readonly url: string };
    };

export type InlineKeyboard = readonly (readonly InlineKeyboardButton[])[];

export const reviewerReasonLabel = "Why this asks: ";

const headerOf = (approvals: readonly ApprovalRequest[]) => {
  const waitsFor = approvals.every(
    ({ serverQuestion }) => serverQuestion !== undefined
  )
    ? "your answer"
    : "your Approval";
  return approvals.length > 1
    ? `These wait for ${waitsFor}:`
    : `This waits for ${waitsFor}:`;
};

const headerLinesOf = (
  approvals: readonly ApprovalRequest[]
): readonly string[] =>
  approvals.every(({ answerLabels }) => answerLabels !== undefined)
    ? []
    : [headerOf(approvals)];

const lineOf = (
  { summary, reviewerReason, serverQuestion }: ApprovalRequest,
  index: number,
  approvals: readonly ApprovalRequest[]
) => {
  const numbered = approvals.length > 1 ? `${index + 1}. ${summary}` : summary;
  const line =
    serverQuestion === undefined
      ? numbered
      : `${numbered}\n${serverQuestion.line}`;
  return reviewerReason === undefined
    ? line
    : `${line}\n${reviewerReasonLabel}${reviewerReason}`;
};

type KeyboardRows = readonly (readonly InlineKeyboardButton[])[];

const serverQuestionRowsOf = (
  { choiceLabels }: ShownServerQuestion,
  pendingApprovalId: string,
  label: (answer: string) => string
): KeyboardRows => [
  ...choiceLabels.map((choiceLabel, choice) => [
    {
      text: label(choiceLabel),
      callback_data: choiceCallbackData(choice, pendingApprovalId),
    },
  ]),
  [
    {
      text: label(codeButtonLabels.decline),
      callback_data: declineCallbackData(pendingApprovalId),
    },
  ],
];

const rejectButton = (
  text: string,
  pendingApprovalId: string
): InlineKeyboardButton => ({
  text,
  callback_data: approvalCallbackData("reject", pendingApprovalId),
});

const detailsButton = (
  text: string,
  pendingApprovalId: string
): InlineKeyboardButton => ({
  text,
  callback_data: detailsCallbackData(pendingApprovalId),
});

const proposalRowsOf = (
  { choiceLabels, offersReject, offersDetails }: ShownProposal,
  pendingApprovalId: string
): KeyboardRows => {
  const codeButtons = [
    ...(offersReject
      ? [rejectButton(codeButtonLabels.reject, pendingApprovalId)]
      : []),
    ...(offersDetails
      ? [detailsButton(codeButtonLabels.details, pendingApprovalId)]
      : []),
  ];
  return [
    ...choiceLabels.map((choiceLabel, choice) => [
      {
        text: choiceLabel,
        callback_data: choiceCallbackData(choice, pendingApprovalId),
      },
    ]),
    ...(codeButtons.length === 0 ? [] : [codeButtons]),
  ];
};

const rowsOf = (
  {
    pendingApprovalId,
    serverQuestion,
    answerLabels,
    alwaysFor,
  }: ApprovalRequest,
  index: number,
  approvals: readonly ApprovalRequest[]
): KeyboardRows => {
  const label = (answer: string) =>
    approvals.length > 1 ? `${answer} ${index + 1}` : answer;
  if (serverQuestion !== undefined) {
    return serverQuestionRowsOf(serverQuestion, pendingApprovalId, label);
  }
  const approveButton = (text: string) => ({
    text: label(text),
    callback_data: approvalCallbackData("approve", pendingApprovalId),
  });
  const details = detailsButton(
    label(codeButtonLabels.details),
    pendingApprovalId
  );
  if (answerLabels !== undefined) {
    return [
      [
        approveButton(answerLabels.approve),
        details,
        rejectButton(label(answerLabels.reject), pendingApprovalId),
      ],
    ];
  }
  return [
    [
      approveButton(codeButtonLabels.approve),
      rejectButton(label(codeButtonLabels.reject), pendingApprovalId),
      details,
    ],
    ...(alwaysFor === undefined
      ? []
      : [
          [
            {
              text: label(alwaysForLabel(alwaysFor)),
              callback_data: approvalCallbackData("always", pendingApprovalId),
            },
          ],
        ]),
  ];
};

export interface ApprovalBlock {
  readonly earlierTexts?: readonly string[];
  readonly text: string;
  readonly keyboard: InlineKeyboard;
  readonly pendingApprovalIds: readonly string[];
}

interface ApprovalRow {
  readonly line: string;
  readonly buttons: KeyboardRows;
  readonly pendingApprovalId: string;
  readonly statusRoom: number;
}

const statusRoomOf = ({ serverQuestion }: ApprovalRequest) =>
  1 +
  (serverQuestion === undefined
    ? maxStatusLength
    : maxServerQuestionStatusLength);

const textWithRoomForStatuses = (
  header: readonly string[],
  rows: readonly ApprovalRow[]
) =>
  blockOf(header, rows).text.length +
  rows.reduce((room, row) => room + row.statusRoom, 0);

const blockOf = (
  header: readonly string[],
  rows: readonly ApprovalRow[]
): ApprovalBlock => ({
  text: [...header, ...rows.map(({ line }) => line)].join("\n"),
  keyboard: rows.flatMap(({ buttons }) => buttons),
  pendingApprovalIds: rows.map(({ pendingApprovalId }) => pendingApprovalId),
});

const gateBlocksOf = (
  approvals: readonly ApprovalRequest[],
  textLimit: number
): readonly ApprovalBlock[] => {
  if (approvals.length === 0) {
    return [];
  }
  const rows = approvals.map((approval, index): ApprovalRow => ({
    line: lineOf(approval, index, approvals),
    buttons: rowsOf(approval, index, approvals),
    pendingApprovalId: approval.pendingApprovalId,
    statusRoom: statusRoomOf(approval),
  }));
  const blocks: ApprovalBlock[] = [];
  let header = headerLinesOf(approvals);
  let open: readonly ApprovalRow[] = [];
  for (const row of rows) {
    if (
      open.length > 0 &&
      textWithRoomForStatuses(header, [...open, row]) > textLimit
    ) {
      blocks.push(blockOf(header, open));
      header = [];
      open = [];
    }
    open = [...open, row];
  }
  blocks.push(blockOf(header, open));
  return blocks;
};

const proposalTextsOf = (approval: ApprovalRequest) => {
  const parts = telegramParts(
    lineOf(approval, 0, [approval]),
    approvalTextLimit - statusRoomOf(approval)
  );
  return { earlierTexts: parts.slice(0, -1), text: parts.at(-1) ?? "" };
};

const proposalBlockOf = (
  approval: ApprovalRequest,
  proposal: ShownProposal
): ApprovalBlock => ({
  ...proposalTextsOf(approval),
  keyboard: proposalRowsOf(proposal, approval.pendingApprovalId),
  pendingApprovalIds: [approval.pendingApprovalId],
});

const isGateApproval = ({ proposal, isBatch }: ApprovalRequest) =>
  proposal === undefined && isBatch === undefined;

const firstPositionOf = (
  { pendingApprovalIds: [first] }: ApprovalBlock,
  approvals: readonly ApprovalRequest[]
) =>
  approvals.findIndex(({ pendingApprovalId }) => pendingApprovalId === first);

export const approvalBlocksOf = (
  approvals: readonly ApprovalRequest[],
  textLimit: number
): readonly ApprovalBlock[] =>
  [
    ...gateBlocksOf(approvals.filter(isGateApproval), textLimit),
    ...approvals.flatMap((approval) =>
      approval.isBatch === undefined ? [] : [batchBlockOf(approval)]
    ),
    ...approvals.flatMap((approval) =>
      approval.proposal === undefined
        ? []
        : [proposalBlockOf(approval, approval.proposal)]
    ),
  ].toSorted(
    (left, right) =>
      firstPositionOf(left, approvals) - firstPositionOf(right, approvals)
  );

const answeredSummaryLength = 100;

const compactSummaryLength = 40;

const compactStatusLength = 60;

const wellFormedPrefix = (text: string, length: number) => {
  const prefix = text.slice(0, length);
  return prefix.isWellFormed() ? prefix : prefix.slice(0, -1);
};

const shortened = (text: string, length: number) =>
  text.length <= length ? text : `${wellFormedPrefix(text, length)}...`;

const shownLineOf = (
  approval: ShownApproval,
  index: number,
  turnApprovals: readonly ShownApproval[]
) => {
  if (approval.status === undefined) {
    return lineOf(approval, index, turnApprovals);
  }
  const { reviewerReason: _answered, ...answered } = approval;
  return `${lineOf(answered, index, turnApprovals)}\n${approval.status}`;
};

type AnsweredShape = (approval: ShownApproval) => ShownApproval;

const asSent: AnsweredShape = (approval) => approval;

const shortenedSummary = (
  { summary, codeSummary }: ShownApproval,
  length: number
) => shortened(codeSummary ?? summary, length);

const withShortSummary: AnsweredShape = (approval) => ({
  ...approval,
  summary: shortenedSummary(approval, answeredSummaryLength),
});

const compact: AnsweredShape = (approval) => ({
  ...approval,
  summary: shortenedSummary(approval, compactSummaryLength),
  ...(approval.status === undefined
    ? {}
    : { status: shortened(approval.status, compactStatusLength) }),
});

const omitted = "omitted" as const;

export const allAnsweredNotice = "All of these were answered";

const shapesByDecreasingDetail: readonly (AnsweredShape | typeof omitted)[] = [
  asSent,
  withShortSummary,
  compact,
  omitted,
];

const editedProposalBlockOf = (
  approval: ShownApproval,
  proposal: ShownProposal
): ApprovalBlock => ({
  text: [
    proposalTextsOf(approval).text,
    ...(approval.status === undefined ? [] : [approval.status]),
  ].join("\n"),
  keyboard:
    approval.status === undefined
      ? proposalRowsOf(proposal, approval.pendingApprovalId)
      : [],
  pendingApprovalIds: [approval.pendingApprovalId],
});

const editedGateBlockOf = (
  turnApprovals: readonly ShownApproval[],
  channelMessageId: string,
  textLimit: number
): ApprovalBlock => {
  const shown = turnApprovals
    .map((approval, index) => ({ approval, index }))
    .filter(({ approval }) => approval.channelMessageId === channelMessageId);
  const header =
    turnApprovals[0]?.channelMessageId === channelMessageId
      ? headerLinesOf(turnApprovals)
      : [];
  const textOf = (shapeAnswered: AnsweredShape | typeof omitted) => {
    const lines = [
      ...header,
      ...shown.flatMap(({ approval, index }) => {
        if (approval.status === undefined) {
          return [shownLineOf(approval, index, turnApprovals)];
        }
        return shapeAnswered === omitted
          ? []
          : [shownLineOf(shapeAnswered(approval), index, turnApprovals)];
      }),
    ];
    return lines.length === 0 ? allAnsweredNotice : lines.join("\n");
  };
  const texts = shapesByDecreasingDetail.map(textOf);
  const fitting =
    texts.find((text) => text.length <= textLimit) ?? texts.at(-1) ?? "";
  return {
    text: fitting,
    keyboard: shown
      .filter(({ approval }) => approval.status === undefined)
      .flatMap(({ approval, index }) => rowsOf(approval, index, turnApprovals)),
    pendingApprovalIds: shown.map(({ approval }) => approval.pendingApprovalId),
  };
};

export const editedApprovalBlockOf = (
  turnApprovals: readonly ShownApproval[],
  channelMessageId: string,
  textLimit: number
): ApprovalBlock => {
  const ownMessage = turnApprovals.find(
    (approval) =>
      approval.channelMessageId === channelMessageId &&
      !isGateApproval(approval)
  );
  if (ownMessage?.isBatch !== undefined) {
    return editedBatchBlockOf(ownMessage);
  }
  return ownMessage?.proposal === undefined
    ? editedGateBlockOf(
        turnApprovals.filter(isGateApproval),
        channelMessageId,
        textLimit
      )
    : editedProposalBlockOf(ownMessage, ownMessage.proposal);
};
