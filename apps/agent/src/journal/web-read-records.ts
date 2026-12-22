import { Schema } from "effect";

import {
  browserStepKinds,
  browserTaskOutcomes,
  browserTaskReasons,
} from "../browser-task/browser-task-result.ts";
import {
  pageReadFailureReasons,
  pageReadStatuses,
  webSearchFailureReasons,
  webSearchProviders,
  webSearchStatuses,
} from "../personal-agent/storage-values.ts";
import { ContentText, IdText } from "./journal-field.ts";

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
} as const;
