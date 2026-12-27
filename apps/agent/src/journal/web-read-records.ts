import { Schema } from "effect";

import {
  browserStepKinds,
  browserTaskOutcomes,
  browserTaskReasons,
} from "../browser-task/browser-task-result.ts";
import { sendOutcomeNames } from "../form-send/send-outcome.ts";
import {
  pageReadFailureReasons,
  pageReadStatuses,
  webSearchFailureReasons,
  webSearchProviders,
  webSearchStatuses,
} from "../personal-agent/storage-values.ts";
import { ContentText, IdText, TimeText } from "./journal-field.ts";

export const webReadRecords = {
  WebSearched: {
    eventId: IdText,
    provider: Schema.Literals(webSearchProviders),
    status: Schema.Literals(webSearchStatuses),
    reason: Schema.optionalKey(Schema.Literals(webSearchFailureReasons)),
    resultCount: Schema.Int,
  },
  PageRead: {
    eventId: IdText,
    host: ContentText,
    status: Schema.Literals(pageReadStatuses),
    reason: Schema.optionalKey(Schema.Literals(pageReadFailureReasons)),
    characterCount: Schema.Int,
  },
  BrowserTaskRan: {
    eventId: IdText,
    host: ContentText,
    steps: Schema.Array(Schema.Literals(browserStepKinds)),
    outcome: Schema.Literals(browserTaskOutcomes),
    reason: Schema.optionalKey(Schema.Literals(browserTaskReasons)),
  },
  FormSendEnded: {
    eventId: IdText,
    host: ContentText,
    steps: Schema.Array(Schema.Literals(browserStepKinds)),
    tappedAt: TimeText,
    outcome: Schema.Literals(sendOutcomeNames),
  },
  FormCodeEnded: {
    eventId: IdText,
    host: ContentText,
    outcome: Schema.Literals(sendOutcomeNames),
  },
} as const;
