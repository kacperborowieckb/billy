import { Equal, Schema } from "effect";

import { textResult } from "../fake-mcp-options.ts";
import type { FakeMcpCallParams } from "../fake-mcp-server.ts";
import { fakeGmailOwner } from "./fake-gmail-inbox.ts";

const onceChoices = ["ALLOW_ONCE", "DENY_ONCE"] as const;

const sendChoices = [
  "ALLOW_ONCE",
  "ALLOW_AUDIENCE_ALWAYS",
  "ALLOW_TOOL_ALWAYS",
  "DENY_ONCE",
] as const;

type Choice = (typeof sendChoices)[number];

const choiceNames: Readonly<Record<Choice, string>> = {
  ALLOW_ONCE: "Allow once",
  ALLOW_AUDIENCE_ALWAYS: "Always allow for these recipients",
  ALLOW_TOOL_ALWAYS: "Always allow this tool",
  DENY_ONCE: "Don't allow",
};

const sendTools = new Set(["send_message", "reply", "forward"]);

const onceTools = new Set([
  "trash_message",
  "trash_thread",
  "apply_sensitive_message_label",
  "apply_sensitive_thread_label",
  "unmark_message_spam",
  "unmark_thread_spam",
  "create_filter",
]);

const recipientsIn = (args: Readonly<Record<string, unknown>>) =>
  ["to", "cc", "bcc"].flatMap((field) => {
    const value = args[field];
    return Array.isArray(value) ? value.map(String) : [];
  });

const goesOnlyToTheOwner = (args: Readonly<Record<string, unknown>>) => {
  const recipients = recipientsIn(args);
  return (
    recipients.length > 0 &&
    recipients.every((address) => address === fakeGmailOwner.address)
  );
};

export const fakeGmailChoicesOf = (
  tool: string,
  args: Readonly<Record<string, unknown>>
): readonly Choice[] | undefined => {
  if (sendTools.has(tool)) {
    return tool === "send_message" && goesOnlyToTheOwner(args)
      ? undefined
      : sendChoices;
  }
  return onceTools.has(tool) ? onceChoices : undefined;
};

const questionOf = (
  tool: string,
  choices: readonly Choice[],
  requestState: string
) => ({
  resultType: "input_required",
  inputRequests: {
    approval_choice: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: `**Gmail** wants to run ${tool}.`,
        requestedSchema: {
          type: "object",
          required: ["approval_choice"],
          properties: {
            approval_choice: {
              type: "string",
              title: `Allow Billy to use ${tool}?`,
              enum: choices,
              enumNames: choices.map((choice) => choiceNames[choice]),
            },
          },
        },
      },
    },
  },
  requestState,
});

export const fakeGmailDenied = textResult(
  "Action canceled. The user declined the confirmation request.",
  true
);

const fakeGmailStateRefused = textResult(
  "The requestState does not belong to these arguments.",
  true
);

const decodeAnswer = Schema.decodeUnknownOption(
  Schema.Struct({
    approval_choice: Schema.Struct({
      action: Schema.Literal("accept"),
      content: Schema.Struct({ approval_choice: Schema.String }),
    }),
  })
);

export type FakeGmailConfirmation =
  | { readonly _tag: "Allowed" }
  | { readonly _tag: "Asked"; readonly answer: object }
  | { readonly _tag: "Denied"; readonly answer: object };

export const createFakeGmailConfirmations = () => {
  const asked = new Map<
    string,
    { readonly tool: string; readonly arguments: unknown }
  >();
  return (
    tool: string,
    args: Readonly<Record<string, unknown>>,
    params: FakeMcpCallParams | undefined
  ): FakeGmailConfirmation => {
    const choices = fakeGmailChoicesOf(tool, args);
    if (choices === undefined) {
      return { _tag: "Allowed" };
    }
    if (params?.inputResponses === undefined) {
      const requestState = `gmail-state-${asked.size + 1}`;
      asked.set(requestState, { tool, arguments: args });
      return { _tag: "Asked", answer: questionOf(tool, choices, requestState) };
    }
    const question = asked.get(String(params.requestState));
    if (!Equal.equals(question, { tool, arguments: args })) {
      return { _tag: "Denied", answer: fakeGmailStateRefused };
    }
    const answer = decodeAnswer(params.inputResponses);
    const choice =
      answer._tag === "Some"
        ? answer.value.approval_choice.content.approval_choice
        : "DENY_ONCE";
    return choice !== "DENY_ONCE" &&
      choices.some((offered) => offered === choice)
      ? { _tag: "Allowed" }
      : { _tag: "Denied", answer: fakeGmailDenied };
  };
};
