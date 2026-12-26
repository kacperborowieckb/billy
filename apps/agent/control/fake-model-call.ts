export type FakeModelPurpose =
  | "turn"
  | "extraction"
  | "compaction"
  | "review"
  | "style-writer"
  | "memory-review"
  | "outcome-review"
  | "goal-help-review"
  | "habit-review"
  | "goal-review"
  | "reminder-check"
  | "quiet-look"
  | "job-planning"
  | "goal-choice"
  | "goal-job"
  | "page-look"
  | "judge";

export interface FakeModelMessage {
  readonly role: string;
  readonly text: string;
}

export interface FakeModelCall {
  readonly api: "AI Gateway" | "Anthropic API";
  readonly anthropicVersion: string | undefined;
  readonly model: string;
  readonly gatewayId: string | undefined;
  readonly metadata: string | undefined;
  readonly collectLogPayload: string | undefined;
  readonly skipCache: string | undefined;
  readonly sessionAffinity: string | undefined;
  readonly lastUserMessage: string;
  readonly toolCalls: readonly string[];
  readonly purpose: FakeModelPurpose;
  readonly messages: readonly FakeModelMessage[];
  readonly usage: FakeModelUsage;
}

export interface FakeModelUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export const toolCallNamesOf = (message: object): readonly string[] =>
  "tool_calls" in message && Array.isArray(message.tool_calls)
    ? message.tool_calls.map(
        (call: { function: { name: string } }) => call.function.name
      )
    : [];
