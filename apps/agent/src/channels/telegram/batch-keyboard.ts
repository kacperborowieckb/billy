import {
  batchButtonLabels,
  codeButtonLabels,
} from "../../approval/code-button-labels.ts";
import {
  everyLineOf,
  selectedLineCountOf,
  selectsLine,
  withLineToggled,
} from "../../approval/line-selection.ts";
import type { ApprovalRequest, ShownApproval } from "../channel.ts";
import {
  approvalCallbackData,
  backCallbackData,
  detailsCallbackData,
  pickCallbackData,
  runCallbackData,
} from "./approval-callback-data.ts";
import type {
  ApprovalBlock,
  InlineKeyboard,
  InlineKeyboardButton,
} from "./approval-keyboard.ts";

const batchHeader = "These wait for your Approval:";

const togglesPerRow = 5;

const batchRowsOf = (
  pendingApprovalId: string,
  lineCount: number
): InlineKeyboard => [
  [
    {
      text: batchButtonLabels.approveAll,
      callback_data: approvalCallbackData("approve", pendingApprovalId),
    },
    ...(lineCount < 2
      ? []
      : [
          {
            text: batchButtonLabels.choose,
            callback_data: pickCallbackData(
              everyLineOf(lineCount),
              pendingApprovalId
            ),
          },
        ]),
    {
      text: batchButtonLabels.rejectAll,
      callback_data: approvalCallbackData("reject", pendingApprovalId),
    },
    {
      text: codeButtonLabels.details,
      callback_data: detailsCallbackData(pendingApprovalId),
    },
  ],
];

const chooseRowsOf = (
  pendingApprovalId: string,
  lineCount: number,
  lineSelection: number
): InlineKeyboard => {
  const toggles = Array.from(
    { length: lineCount },
    (_, lineIndex): InlineKeyboardButton => ({
      text: selectsLine(lineSelection, lineIndex)
        ? `✓ ${lineIndex + 1}`
        : `${lineIndex + 1}`,
      callback_data: pickCallbackData(
        withLineToggled(lineSelection, lineIndex),
        pendingApprovalId
      ),
    })
  );
  const toggleRows = Array.from(
    { length: Math.ceil(lineCount / togglesPerRow) },
    (_, row) => toggles.slice(row * togglesPerRow, (row + 1) * togglesPerRow)
  );
  const selected = selectedLineCountOf(lineSelection, lineCount);
  return [
    ...toggleRows,
    [
      ...(selected === 0
        ? []
        : [
            {
              text: batchButtonLabels.run(selected),
              callback_data: runCallbackData(lineSelection, pendingApprovalId),
            },
          ]),
      {
        text: batchButtonLabels.back,
        callback_data: backCallbackData(pendingApprovalId),
      },
    ],
  ];
};

export const lineSelectionKeyboardOf = ({
  pendingApprovalId,
  lineCount,
  lineSelection,
}: {
  readonly pendingApprovalId: string;
  readonly lineCount: number;
  readonly lineSelection?: number | undefined;
}): InlineKeyboard =>
  lineSelection === undefined
    ? batchRowsOf(pendingApprovalId, lineCount)
    : chooseRowsOf(pendingApprovalId, lineCount, lineSelection);

const firstKeyboardOf = ({ pendingApprovalId, batchLines }: ApprovalRequest) =>
  batchRowsOf(pendingApprovalId, batchLines?.length ?? 0);

export const batchBlockOf = (approval: ApprovalRequest): ApprovalBlock => ({
  text: [batchHeader, approval.summary].join("\n"),
  keyboard: firstKeyboardOf(approval),
  pendingApprovalIds: [approval.pendingApprovalId],
});

export const editedBatchBlockOf = (approval: ShownApproval): ApprovalBlock => ({
  text:
    approval.status === undefined
      ? [batchHeader, approval.summary].join("\n")
      : `${approval.summary}\n${approval.status}`,
  keyboard: approval.status === undefined ? firstKeyboardOf(approval) : [],
  pendingApprovalIds: [approval.pendingApprovalId],
});
