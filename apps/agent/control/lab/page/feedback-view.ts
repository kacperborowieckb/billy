import type { LabRun } from "../../../src/lab/lab-run-schema.ts";
import type { OwnerFeedback } from "../feedback-of-owners.ts";
import { element, localTime, paragraph, textBlock, wordsOf } from "./dom.ts";
import { readFromLab } from "./lab-api.ts";
import { runAddressOf } from "./run-address.ts";
import type { LabView } from "./view.ts";

const runElement = (run: LabRun, ownerId: string, isAbout: boolean) =>
  element(
    "li",
    {},
    element(
      "a",
      { href: runAddressOf({ runId: run.id, ownerId }) },
      `${wordsOf(run.kind)}: ${wordsOf(run.outcome)}`
    ),
    ` ${localTime(run.recordedAt)}${isAbout ? " (the feedback is about this run)" : ""}`
  );

const feedbackElement = ({
  feedbackId,
  ownerId,
  sentAt,
  words,
  runs,
}: OwnerFeedback) =>
  element(
    "section",
    { className: "step" },
    element("h2", {}, localTime(sentAt)),
    words === null
      ? paragraph("The Owner sent no words.", "quiet")
      : textBlock(words),
    runs.length === 0
      ? paragraph("No run is attached.", "quiet")
      : element(
          "ul",
          {},
          ...runs.map((run, index) => runElement(run, ownerId, index === 0))
        ),
    paragraph(`Owner ${ownerId}, feedback ${feedbackId}`, "quiet")
  );

export const feedbackView: LabView = {
  id: "feedback",
  title: "Feedback",
  open: async () => {
    const { feedback } = await readFromLab<{
      feedback: readonly OwnerFeedback[];
    }>("/api/feedback");
    return element(
      "section",
      {},
      element("h1", {}, "Feedback"),
      ...(feedback.length === 0
        ? [paragraph("No open feedback. An Owner sends it with /feedback.")]
        : feedback.map(feedbackElement))
    );
  },
};
