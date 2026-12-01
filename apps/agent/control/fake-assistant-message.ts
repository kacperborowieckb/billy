import { proactiveMarker } from "../src/personal-agent/proactive-marker.ts";
import { scheduledTaskMarker } from "../src/personal-agent/scheduled-task-section.ts";
import {
  fakeBriefMessage,
  fakeBriefMoveMessage,
  isFakeBriefMove,
} from "./fake-brief.ts";
import { withoutBurstLabel } from "./fake-completion.ts";
import { fakeConnectMessage, isFakeConnectMessage } from "./fake-connect.ts";
import {
  fakeFollowUpClosePrefix,
  fakeFollowUpRequest,
  fakeFollowUpRequestPrefix,
  fakeFollowUpRun,
} from "./fake-follow-up.ts";
import { fakeIdentityMessage, isFakeIdentityMessage } from "./fake-identity.ts";
import { fakeKeepMessage, fakeKeepPrefix } from "./fake-keep.ts";
import { fakeMcpMessage, isFakeMcpMessage } from "./fake-mcp.ts";
import { fakeNoteEditMessage, isFakeNoteEdit } from "./fake-note-edits.ts";
import { fakeOfferMessage, isFakeOffer } from "./fake-offer.ts";
import {
  fakeOpenLoopMessage,
  isFakeOpenLoopMessage,
} from "./fake-open-loops.ts";
import { fakeProposalMessage, fakeProposalPrefix } from "./fake-proposal.ts";
import { fakeReactionMessage, isFakeReaction } from "./fake-reaction.ts";
import { fakeRecallMessage, fakeRecallPrefix } from "./fake-recall.ts";
import {
  fakeCancelReminderMessage,
  fakeCancelReminderPrefix,
} from "./fake-schedule-cancel.ts";
import {
  fakeScheduleMessage,
  fakeScheduledTaskMessage,
  isFakeScheduleRequest,
} from "./fake-schedule.ts";
import { fakeSmallTalkMessage, isFakeSmallTalk } from "./fake-small-talk.ts";
import {
  fakeStyleRuleMessage,
  isFakeStyleRuleMessage,
} from "./fake-style-rule.ts";
import {
  fakeTimeZoneMessage,
  isFakeTimeZoneMessage,
} from "./fake-time-zone.ts";
import { fakeUndoMessage, isFakeUndoRequest } from "./fake-undo.ts";
import {
  fakeWebSearchMessage,
  fakeWebSearchPrefix,
} from "./fake-web-search.ts";
import {
  fakeCalendarMessage,
  isFakeCalendarMessage,
} from "./mcp-flow/fake-calendar-model.ts";
import {
  fakeNotionAnswerMessage,
  fakeNotionMessage,
  isFakeNotionAnswer,
  isFakeNotionMessage,
} from "./mcp-flow/fake-notion-model.ts";

export const fakeReplyPrefix = "You said: ";

const fakeScheduledTaskTurnMessage = (
  prompt: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (prompt.startsWith(fakeProposalPrefix)) {
    return fakeProposalMessage(prompt, toolResult);
  }
  if (isFakeOffer(prompt)) {
    return fakeOfferMessage(prompt, toolResult, systemText);
  }
  if (isFakeIdentityMessage(prompt)) {
    return fakeIdentityMessage(prompt, toolResult, systemText);
  }
  return prompt.startsWith(fakeWebSearchPrefix)
    ? fakeWebSearchMessage(prompt, toolResult)
    : fakeScheduledTaskMessage(prompt);
};

const fakeProactiveTurnMessage = (
  prompt: string,
  toolResult: string | undefined,
  systemText: string
) =>
  prompt.includes(fakeFollowUpClosePrefix)
    ? fakeFollowUpRun(prompt, toolResult)
    : fakeBriefMessage(systemText, toolResult);

const fakeStyleRuleOrEchoMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const request = withoutBurstLabel(ownerText);
  return isFakeStyleRuleMessage(request)
    ? fakeStyleRuleMessage(request, toolResult, systemText)
    : { role: "assistant", content: `${fakeReplyPrefix}${ownerText}` };
};

const isFakePreferenceMessage = (ownerText: string) =>
  isFakeIdentityMessage(ownerText) || isFakeTimeZoneMessage(ownerText);

const fakePreferenceMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  isFakeIdentityMessage(ownerText)
    ? fakeIdentityMessage(ownerText, toolResult, systemText)
    : fakeTimeZoneMessage(ownerText, toolResult, systemText);

const isFakeScheduleOrFollowUpRequest = (ownerText: string) =>
  isFakeScheduleRequest(ownerText) ||
  ownerText.startsWith(fakeFollowUpRequestPrefix);

const fakeScheduleOrFollowUpMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  ownerText.startsWith(fakeFollowUpRequestPrefix)
    ? fakeFollowUpRequest(ownerText, toolResult, systemText)
    : fakeScheduleMessage(ownerText, toolResult, systemText);

const isFakeCancelOrUndo = (ownerText: string) =>
  ownerText.startsWith(fakeCancelReminderPrefix) ||
  isFakeUndoRequest(withoutBurstLabel(ownerText));

const fakeCancelOrUndoMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  ownerText.startsWith(fakeCancelReminderPrefix)
    ? fakeCancelReminderMessage(ownerText, toolResult)
    : fakeUndoMessage(toolResult, systemText);

export const fakeAssistantMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (systemText.includes(proactiveMarker)) {
    return fakeProactiveTurnMessage(ownerText, toolResult, systemText);
  }
  if (systemText.includes(scheduledTaskMarker)) {
    return fakeScheduledTaskTurnMessage(ownerText, toolResult, systemText);
  }
  if (isFakeNotionMessage(ownerText)) {
    return fakeNotionMessage(ownerText, toolResult);
  }
  if (isFakeNotionAnswer(ownerText)) {
    return fakeNotionAnswerMessage(toolResult);
  }
  if (isFakeCalendarMessage(ownerText)) {
    return fakeCalendarMessage(ownerText, toolResult);
  }
  if (isFakeConnectMessage(ownerText)) {
    return fakeConnectMessage(ownerText, toolResult);
  }
  if (isFakeMcpMessage(ownerText)) {
    return fakeMcpMessage(ownerText, toolResult);
  }
  if (isFakeSmallTalk(ownerText)) {
    return fakeSmallTalkMessage(toolResult);
  }
  if (isFakeReaction(ownerText)) {
    return fakeReactionMessage(ownerText, toolResult);
  }
  if (isFakeBriefMove(ownerText)) {
    return fakeBriefMoveMessage(toolResult, systemText);
  }
  const request = withoutBurstLabel(ownerText);
  if (isFakePreferenceMessage(request)) {
    return fakePreferenceMessage(request, toolResult, systemText);
  }
  if (isFakeScheduleOrFollowUpRequest(request)) {
    return fakeScheduleOrFollowUpMessage(request, toolResult, systemText);
  }
  if (isFakeCancelOrUndo(ownerText)) {
    return fakeCancelOrUndoMessage(ownerText, toolResult, systemText);
  }
  if (request.startsWith(fakeWebSearchPrefix)) {
    return fakeWebSearchMessage(request, toolResult);
  }
  if (ownerText.startsWith(fakeRecallPrefix)) {
    return fakeRecallMessage(ownerText, toolResult);
  }
  if (isFakeNoteEdit(ownerText)) {
    return fakeNoteEditMessage(ownerText, toolResult);
  }
  if (isFakeOpenLoopMessage(ownerText)) {
    return fakeOpenLoopMessage(ownerText, toolResult);
  }
  if (isFakeOffer(ownerText)) {
    return fakeOfferMessage(ownerText, toolResult, systemText);
  }
  return ownerText.startsWith(fakeKeepPrefix)
    ? fakeKeepMessage(ownerText, toolResult)
    : fakeStyleRuleOrEchoMessage(ownerText, toolResult, systemText);
};
