import { proactiveMarker } from "../src/personal-agent/proactive-marker.ts";
import { scheduledTaskMarker } from "../src/personal-agent/scheduled-task-section.ts";
import { fakeBillyPageMessage, isFakeBillyPage } from "./fake-billy-page.ts";
import {
  fakeBriefMessage,
  fakeBriefMoveMessage,
  isFakeBriefMove,
} from "./fake-brief.ts";
import {
  fakeChangesListMessage,
  isFakeChangesListRequest,
} from "./fake-changes-list.ts";
import { withoutBurstLabel } from "./fake-completion.ts";
import { fakeConnectMessage, isFakeConnectMessage } from "./fake-connect.ts";
import { fakeEchoMessage } from "./fake-echo.ts";
import {
  fakeFileQuestionMessage,
  isFakeFileQuestion,
} from "./fake-file-model.ts";
import {
  fakeFollowUpClosePrefix,
  fakeFollowUpRequest,
  fakeFollowUpRequestPrefix,
  fakeFollowUpRun,
} from "./fake-follow-up.ts";
import {
  fakeRecallOrForgetMessage,
  isFakeRecallOrForget,
} from "./fake-forget.ts";
import { fakeGoalMessage, isFakeGoalMessage } from "./fake-goal.ts";
import {
  fakeListGrantsMessage,
  isFakeListGrantsRequest,
} from "./fake-grants.ts";
import { fakeIdentityMessage, isFakeIdentityMessage } from "./fake-identity.ts";
import { fakeKeepMessage, isFakeKeepMessage } from "./fake-keep.ts";
import {
  fakeLoadToolsMessage,
  isFakeLoadToolsMessage,
} from "./fake-load-tools.ts";
import { fakeMcpMessage, isFakeMcpMessage } from "./fake-mcp.ts";
import { fakeMuteMessage, isFakeMuteMessage } from "./fake-mute.ts";
import { fakeNoteEditMessage, isFakeNoteEdit } from "./fake-note-edits.ts";
import { fakeOfferMessage, isFakeOffer } from "./fake-offer.ts";
import {
  fakeOnboardingSkipMessage,
  fakeOnboardingQuestionMessage,
  isFakeFirstOnboardingTurn,
  isFakeOnboardingSkip,
} from "./fake-onboarding.ts";
import {
  fakeOpenLoopMessage,
  isFakeOpenLoopMessage,
} from "./fake-open-loops.ts";
import { fakeOwnWorkMessage, isFakeOwnWorkMessage } from "./fake-own-work.ts";
import { fakePageChangeMessage, isFakePageChange } from "./fake-page-change.ts";
import { fakePageReadMessage, fakePageReadPrefix } from "./fake-page-read.ts";
import {
  fakePlannedJobMessage,
  isFakePlannedJobMessage,
} from "./fake-planned-job.ts";
import { fakeFactMessage, isFakeFactMessage } from "./fake-profile.ts";
import {
  fakeNoteProposalMessage,
  fakeNoteProposalPrefix,
  fakeProposalMessage,
  fakeProposalPrefix,
} from "./fake-proposal.ts";
import {
  fakeQuietHoursMessage,
  isFakeQuietHoursMessage,
} from "./fake-quiet-hours.ts";
import { fakeReactionMessage, isFakeReaction } from "./fake-reaction.ts";
import {
  fakeRoutineMessage,
  fakeRoutineOpPrefix,
  isFakeRoutineMessage,
} from "./fake-routine.ts";
import {
  fakeCancelReminderMessage,
  fakeCancelReminderPrefix,
  fakeEditReminderMessage,
  fakeEditReminderPrefix,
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
import {
  fakeInvoiceFileMessage,
  fakeTriggerRunMessage,
  fakeWatchMessage,
  isFakeInvoiceFile,
  isFakeTriggerRun,
  isFakeWatchRequest,
} from "./fake-trigger.ts";
import { fakeUndoMessage, isFakeUndoRequest } from "./fake-undo.ts";
import {
  fakeWebSearchMessage,
  fakeWebSearchPrefix,
} from "./fake-web-search.ts";
import { fakeWorkLogMessage, isFakeWorkLogMessage } from "./fake-work-log.ts";
import {
  fakeCalendarMessage,
  isFakeCalendarMessage,
} from "./mcp-flow/fake-calendar-model.ts";
import {
  fakeGmailMessage,
  isFakeGmailMessage,
} from "./mcp-flow/fake-gmail-model.ts";
import {
  fakeNotionAnswerMessage,
  fakeNotionMessage,
  isFakeNotionAnswer,
  isFakeNotionMessage,
} from "./mcp-flow/fake-notion-model.ts";

const isFakeOutsideRead = (request: string) =>
  request.startsWith(fakeWebSearchPrefix) ||
  request.startsWith(fakePageReadPrefix);

const fakeOutsideReadMessage = (
  request: string,
  toolResult: string | undefined
) =>
  request.startsWith(fakeWebSearchPrefix)
    ? fakeWebSearchMessage(request, toolResult)
    : fakePageReadMessage(request, toolResult);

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
  if (prompt.startsWith(fakeRoutineOpPrefix)) {
    return fakeRoutineMessage(prompt, toolResult, systemText);
  }
  if (isFakeCalendarMessage(prompt)) {
    return toolResult === undefined
      ? fakeCalendarMessage(prompt, toolResult, systemText)
      : fakeScheduledTaskMessage(prompt);
  }
  if (isFakeGmailMessage(prompt)) {
    return fakeGmailMessage(prompt, toolResult);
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
    : fakeEchoMessage(ownerText);
};

const isFakePreferenceMessage = (ownerText: string) =>
  isFakeIdentityMessage(ownerText) ||
  isFakeTimeZoneMessage(ownerText) ||
  isFakeOnboardingSkip(ownerText) ||
  isFakeMuteMessage(ownerText) ||
  isFakeOwnWorkMessage(ownerText) ||
  isFakeQuietHoursMessage(ownerText) ||
  isFakeFactMessage(ownerText);

const fakePreferenceMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (isFakeIdentityMessage(ownerText)) {
    return fakeIdentityMessage(ownerText, toolResult, systemText);
  }
  if (isFakeOnboardingSkip(ownerText)) {
    return fakeOnboardingSkipMessage(ownerText, toolResult);
  }
  if (isFakeOwnWorkMessage(ownerText)) {
    return fakeOwnWorkMessage(ownerText, toolResult);
  }
  if (isFakeMuteMessage(ownerText)) {
    return fakeMuteMessage(ownerText, toolResult);
  }
  if (isFakeQuietHoursMessage(ownerText)) {
    return fakeQuietHoursMessage(ownerText, toolResult);
  }
  return isFakeFactMessage(ownerText)
    ? fakeFactMessage(ownerText, toolResult, systemText)
    : fakeTimeZoneMessage(ownerText, toolResult, systemText);
};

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
  ownerText.startsWith(fakeEditReminderPrefix) ||
  isFakeUndoRequest(ownerText) ||
  isFakeChangesListRequest(ownerText) ||
  isFakeListGrantsRequest(ownerText);

const fakeCancelOrUndoMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (ownerText.startsWith(fakeEditReminderPrefix)) {
    return fakeEditReminderMessage(ownerText, toolResult);
  }
  if (isFakeChangesListRequest(ownerText)) {
    return fakeChangesListMessage(ownerText, toolResult, systemText);
  }
  if (isFakeListGrantsRequest(ownerText)) {
    return fakeListGrantsMessage(toolResult);
  }
  return ownerText.startsWith(fakeCancelReminderPrefix)
    ? fakeCancelReminderMessage(ownerText, toolResult)
    : fakeUndoMessage(toolResult, systemText);
};

const isFakeRecallForgetOrFile = (request: string) =>
  request.startsWith(fakeNoteProposalPrefix) ||
  isFakeRecallOrForget(request) ||
  isFakeFileQuestion(request);

const fakeRecallForgetOrFileMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (request.startsWith(fakeNoteProposalPrefix)) {
    return fakeNoteProposalMessage(request, toolResult);
  }
  return isFakeFileQuestion(request)
    ? fakeFileQuestionMessage(request, toolResult)
    : fakeRecallOrForgetMessage(request, toolResult);
};

const isFakeRoutineRecallOrForget = (request: string) =>
  isFakeWatchRequest(request) ||
  isFakeBillyPage(request) ||
  isFakePageChange(request) ||
  isFakeRoutineMessage(request) ||
  isFakeWorkLogMessage(request) ||
  isFakeGoalMessage(request) ||
  isFakePlannedJobMessage(request) ||
  isFakeRecallForgetOrFile(request);

const fakeRoutineRecallOrForgetMessage = (
  request: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (isFakeBillyPage(request)) {
    return fakeBillyPageMessage(request, toolResult, systemText);
  }
  if (isFakePageChange(request)) {
    return fakePageChangeMessage(request, toolResult, systemText);
  }
  if (isFakeWatchRequest(request)) {
    return fakeWatchMessage(request, toolResult, systemText);
  }
  if (isFakeWorkLogMessage(request)) {
    return fakeWorkLogMessage(toolResult);
  }
  if (isFakeGoalMessage(request)) {
    return fakeGoalMessage(request, toolResult);
  }
  if (isFakePlannedJobMessage(request)) {
    return fakePlannedJobMessage(request, toolResult);
  }
  return isFakeRoutineMessage(request)
    ? fakeRoutineMessage(request, toolResult, systemText)
    : fakeRecallForgetOrFileMessage(request, toolResult);
};

const fakeTriggerOrScheduledTaskMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  isFakeTriggerRun(systemText)
    ? fakeTriggerRunMessage(ownerText, systemText, toolResult)
    : fakeScheduledTaskTurnMessage(ownerText, toolResult, systemText);

const fakeInvoiceStyleRuleOrEchoMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) =>
  isFakeInvoiceFile(ownerText)
    ? fakeInvoiceFileMessage(ownerText, toolResult, systemText)
    : fakeStyleRuleOrEchoMessage(ownerText, toolResult, systemText);

const fakeConversationMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  const request = withoutBurstLabel(ownerText);
  if (isFakeFirstOnboardingTurn(request, systemText)) {
    return fakeOnboardingQuestionMessage;
  }
  if (isFakeNotionMessage(request)) {
    return fakeNotionMessage(request, toolResult);
  }
  if (isFakeNotionAnswer(request)) {
    return fakeNotionAnswerMessage(toolResult);
  }
  if (isFakeCalendarMessage(request)) {
    return fakeCalendarMessage(request, toolResult, systemText);
  }
  if (isFakeGmailMessage(request)) {
    return fakeGmailMessage(request, toolResult);
  }
  if (isFakeConnectMessage(request)) {
    return fakeConnectMessage(request, toolResult);
  }
  if (isFakeMcpMessage(request)) {
    return fakeMcpMessage(request, toolResult);
  }
  if (isFakeSmallTalk(request)) {
    return fakeSmallTalkMessage(toolResult);
  }
  if (isFakeReaction(request)) {
    return fakeReactionMessage(request, toolResult);
  }
  if (isFakeBriefMove(request)) {
    return fakeBriefMoveMessage(toolResult, systemText);
  }
  if (isFakePreferenceMessage(request)) {
    return fakePreferenceMessage(request, toolResult, systemText);
  }
  if (isFakeScheduleOrFollowUpRequest(request)) {
    return fakeScheduleOrFollowUpMessage(request, toolResult, systemText);
  }
  if (isFakeCancelOrUndo(request)) {
    return fakeCancelOrUndoMessage(request, toolResult, systemText);
  }
  if (isFakeOutsideRead(request)) {
    return fakeOutsideReadMessage(request, toolResult);
  }
  if (isFakeRoutineRecallOrForget(request)) {
    return fakeRoutineRecallOrForgetMessage(request, toolResult, systemText);
  }
  if (isFakeNoteEdit(request)) {
    return fakeNoteEditMessage(request, toolResult);
  }
  if (isFakeOpenLoopMessage(request)) {
    return fakeOpenLoopMessage(request, toolResult);
  }
  if (isFakeOffer(request)) {
    return fakeOfferMessage(request, toolResult, systemText);
  }
  return isFakeKeepMessage(request)
    ? fakeKeepMessage(request, toolResult)
    : fakeInvoiceStyleRuleOrEchoMessage(ownerText, toolResult, systemText);
};

export const fakeAssistantMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (systemText.includes(proactiveMarker)) {
    return fakeProactiveTurnMessage(ownerText, toolResult, systemText);
  }
  if (systemText.includes(scheduledTaskMarker)) {
    return fakeTriggerOrScheduledTaskMessage(ownerText, toolResult, systemText);
  }
  const request = withoutBurstLabel(ownerText);
  return isFakeLoadToolsMessage(request)
    ? fakeLoadToolsMessage(request, toolResult, (next, nextResult) =>
        fakeConversationMessage(next, nextResult, systemText)
      )
    : fakeConversationMessage(ownerText, toolResult, systemText);
};
