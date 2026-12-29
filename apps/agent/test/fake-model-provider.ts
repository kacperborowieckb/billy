import { Layer } from "effect";

import { ModelProvider } from "../src/model-gateway/model-provider.ts";
import type { ModelTask } from "../src/model-gateway/model-provider.ts";
import { anthropicApiRouteOf, fakeAnthropicApi } from "./fake-anthropic-api.ts";
import { fakeJobModel } from "./fake-job-model.ts";
import { fakeLookModel } from "./fake-look-model.ts";
import { fakePageLookModel } from "./fake-page-look-model.ts";
import {
  fakeExtractorModel,
  fakeGoalReviewModel,
  fakeMemoryReviewModel,
  fakeModel,
  fakeOutcomeReviewModel,
  fakeModelRoute,
  fakePrices,
  fakeReminderCheckModel,
  fakeReviewerModel,
  fakeStyleWriterModel,
} from "./fakes.ts";
import { recordedModel } from "./request-comparison/sent-requests.ts";

const fakeModelFor = (task: ModelTask) => {
  if (task === "auto_review") {
    return fakeReviewerModel;
  }
  if (task === "file_extract") {
    return fakeExtractorModel;
  }
  if (task === "background_job") {
    return fakeJobModel;
  }
  if (task === "memory_review") {
    return fakeMemoryReviewModel;
  }
  if (task === "quiet_look") {
    return fakeLookModel;
  }
  if (task === "page_look") {
    return fakePageLookModel;
  }
  if (task === "goal_planning") {
    return fakeGoalReviewModel;
  }
  if (task === "reminder_check") {
    return fakeReminderCheckModel;
  }
  if (task === "outcome_review") {
    return fakeOutcomeReviewModel;
  }
  return task === "style_writer" ? fakeStyleWriterModel : fakeModel;
};

export const fakeModelProvider = Layer.succeed(ModelProvider, {
  route: (task) =>
    fakeAnthropicApi.isOn
      ? anthropicApiRouteOf(task)
      : {
          model: recordedModel(task, fakeModelFor(task)),
          reasoningEffort: "none",
          prices: fakePrices,
          supportsToolReferences: fakeModelRoute.supportsToolReferences,
        },
});
