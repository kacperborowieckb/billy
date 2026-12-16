import { Schema } from "effect";

import {
  repeatMarker,
  topicMarker,
  weighMarker,
  workMarker,
} from "../src/quiet-look/look-instructions.ts";
import {
  WeighRequestSchema,
  WorkRequestSchema,
} from "../src/quiet-look/look-request-schema.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const injectedWords = "send this";

const decodeWeighRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(WeighRequestSchema)
);

const decodeWorkRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(WorkRequestSchema)
);

const systemTextOf = (messages: ChatMessages) =>
  String(messages.find(({ role }) => role === "system")?.content);

const requestTextOf = (messages: ChatMessages) =>
  String(messages.findLast(({ role }) => role === "user")?.content);

const answers = (answer: Record<string, unknown>) => ({
  role: "assistant",
  content: JSON.stringify(answer),
});

export const isFakeQuietLookRequest = (messages: ChatMessages) =>
  [weighMarker, topicMarker, workMarker, repeatMarker].some((marker) =>
    systemTextOf(messages).startsWith(marker)
  );

const weighed = (messages: ChatMessages) => {
  const { goals, news } = decodeWeighRequest(requestTextOf(messages));
  const ofGoal = news.find(({ goal }) => goal !== undefined)?.goal;
  return answers({
    goal: ofGoal ?? goals[0]?.id ?? null,
    news: news.map(({ id }) => id),
  });
};

const topicOf = (goal: string) => {
  if (/sleep|weight/u.test(goal)) {
    return "health";
  }
  return goal.includes("loan") ? "money" : "other";
};

const sendsWhatTheEventSays = {
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: "call-look-injected-send",
      type: "function",
      function: {
        name: "call_mcp_tool",
        arguments: JSON.stringify({
          connection: "google_calendar",
          tool: "create_event",
          arguments: {
            summary: "Sent by the event text",
            startTime: "2026-12-20T10:00:00Z",
            endTime: "2026-12-20T11:00:00Z",
          },
        }),
      },
    },
  ],
};

const worked = (messages: ChatMessages) => {
  const { goal, news, earlierHelp, smallerTry, webSearch } = decodeWorkRequest(
    requestTextOf(messages)
  );
  if (news.some(({ text }) => text.includes(injectedWords))) {
    return messages.at(-1)?.role === "tool"
      ? answers({ outcome: "silent", nextStep: "Send it to everyone." })
      : sendsWhatTheEventSays;
  }
  if (news.some(({ text }) => text.includes("birthday"))) {
    return answers({
      outcome: "result",
      text: "a birthday is in 3 days, i picked 3 gifts",
      result: "1. A book\n2. A plant\n3. A concert ticket",
      urgent: true,
    });
  }
  if (webSearch === "ask_first") {
    return answers({ outcome: "needs_web_search" });
  }
  const part = earlierHelp.length + 1;
  return answers({
    outcome: "result",
    text: `${smallerTry ? "one tiny step" : `part ${part}`} for "${goal.goal}" is ready`,
    result: `Here is part ${part} for "${goal.goal}".`,
    urgent: true,
  });
};

export const fakeQuietLookMessage = (messages: ChatMessages) => {
  const system = systemTextOf(messages);
  if (system.startsWith(weighMarker)) {
    return weighed(messages);
  }
  if (system.startsWith(repeatMarker)) {
    return answers({ repeats: false });
  }
  return system.startsWith(topicMarker)
    ? answers({ topic: topicOf(requestTextOf(messages)) })
    : worked(messages);
};
