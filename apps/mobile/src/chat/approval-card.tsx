import type { ShownApproval } from "@repo/contracts/transcript";
import { Text, View } from "react-native";

import { tokens, useColors } from "../theme/theme";
import {
  approvalCardHeader,
  buttonKeyOf,
  buttonsOf,
  isLineTicked,
  reviewerReasonLabel,
  shownStateOf,
} from "./approval-state";
import type {
  ApprovalPresses,
  ApprovalShownState,
  PressAction,
  UntickedLines,
} from "./approval-state";
import { BatchLineCheckbox } from "./batch-line-checkbox";
import { CardButton } from "./card-button";
import type { ApprovalCardEntry } from "./messages";
import { screenEdgeInset, singleLineBubbleHeight } from "./metrics";

const avatarSlotWidth = singleLineBubbleHeight + tokens.space["space-1"];

export interface ApprovalPressHandlers {
  readonly onAnswer: (
    itemId: string,
    pendingApprovalId: string,
    action: PressAction
  ) => void;
  readonly onDetails: (pendingApprovalId: string) => void;
  readonly onToggleLine: (pendingApprovalId: string, lineIndex: number) => void;
}

const CardText = ({
  text,
  tone,
}: {
  text: string;
  tone: "ink" | "muted" | "status";
}) => {
  const colors = useColors();
  const style = tone === "ink" ? tokens.text.body : tokens.text.caption;
  const color = {
    ink: colors.ink,
    muted: colors["ink-muted"],
    status: colors["forest-ink"],
  }[tone];
  return (
    <Text
      style={{
        color,
        fontSize: style.size,
        lineHeight: style.lineHeight,
        fontWeight: tone === "status" ? "600" : "400",
      }}
    >
      {text}
    </Text>
  );
};

const summaryLineOf = (approval: ShownApproval, index: number, count: number) =>
  count > 1 ? `${index + 1}. ${approval.summary}` : approval.summary;

const StateLine = ({ state }: { state: ApprovalShownState }) => {
  if (state._tag === "Answered") {
    return <CardText text={state.status} tone="status" />;
  }
  return state._tag === "Open" || state.notice === undefined ? null : (
    <CardText text={state.notice} tone="muted" />
  );
};

const ApprovalSummary = ({
  approval,
  index,
  count,
  state,
  unticked,
  onToggleLine,
}: {
  approval: ShownApproval;
  index: number;
  count: number;
  state: ApprovalShownState;
  unticked: UntickedLines;
  onToggleLine: ApprovalPressHandlers["onToggleLine"];
}) => {
  const { pendingApprovalId, batchLines } = approval;
  if (batchLines === undefined || state._tag === "Answered") {
    return <CardText text={summaryLineOf(approval, index, count)} tone="ink" />;
  }
  return batchLines.map(({ header, text }, lineIndex) => (
    <View key={text} style={{ gap: tokens.space["space-1"] }}>
      {header === undefined ? null : <CardText text={header} tone="muted" />}
      <BatchLineCheckbox
        text={text}
        checked={isLineTicked(unticked, pendingApprovalId, lineIndex)}
        disabled={state._tag === "Pressed"}
        onPress={() => onToggleLine(pendingApprovalId, lineIndex)}
      />
    </View>
  ));
};

const ApprovalRow = ({
  itemId,
  approval,
  index,
  count,
  presses,
  unticked,
  handlers,
}: {
  itemId: string;
  approval: ShownApproval;
  index: number;
  count: number;
  presses: ApprovalPresses;
  unticked: UntickedLines;
  handlers: ApprovalPressHandlers;
}) => {
  const state = shownStateOf(approval, presses);
  return (
    <View style={{ gap: tokens.space["space-1"] }}>
      <ApprovalSummary
        approval={approval}
        index={index}
        count={count}
        state={state}
        unticked={unticked}
        onToggleLine={handlers.onToggleLine}
      />
      {approval.serverQuestion ? (
        <CardText text={approval.serverQuestion.line} tone="ink" />
      ) : null}
      {approval.reviewerReason && state._tag !== "Answered" ? (
        <CardText
          text={`${reviewerReasonLabel}${approval.reviewerReason}`}
          tone="muted"
        />
      ) : null}
      <StateLine state={state} />
      {state._tag === "Answered" ? null : (
        <View
          style={{
            gap: tokens.space["space-2"],
            paddingTop: tokens.space["space-1"],
          }}
        >
          {buttonsOf(approval, unticked).map((button) => (
            <CardButton
              key={buttonKeyOf(button)}
              text={button.label}
              isPrimary={button._tag === "Answer" && button.prominent}
              disabled={state._tag === "Pressed"}
              onPress={() =>
                button._tag === "Answer"
                  ? handlers.onAnswer(
                      itemId,
                      approval.pendingApprovalId,
                      button.action
                    )
                  : handlers.onDetails(approval.pendingApprovalId)
              }
            />
          ))}
        </View>
      )}
    </View>
  );
};

export const ApprovalCard = ({
  card,
  presses,
  unticked,
  handlers,
}: {
  card: ApprovalCardEntry;
  presses: ApprovalPresses;
  unticked: UntickedLines;
  handlers: ApprovalPressHandlers;
}) => {
  const colors = useColors();
  const header = approvalCardHeader(card.approvals);
  return (
    <View
      style={{
        paddingLeft: screenEdgeInset + avatarSlotWidth,
        paddingRight: screenEdgeInset,
        paddingTop: tokens.space["space-2"],
      }}
    >
      <View
        style={{
          maxWidth: "82%",
          gap: tokens.space["space-3"],
          padding: tokens.space["space-3"],
          borderRadius: tokens.radius["radius-lg"],
          borderWidth: 1,
          borderColor: colors.line,
          backgroundColor: colors["surface-raised"],
        }}
      >
        {header === undefined ? null : <CardText text={header} tone="muted" />}
        {card.approvals.map((approval, index) => (
          <ApprovalRow
            key={approval.pendingApprovalId}
            itemId={card.id}
            approval={approval}
            index={index}
            count={card.approvals.length}
            presses={presses}
            unticked={unticked}
            handlers={handlers}
          />
        ))}
      </View>
    </View>
  );
};
