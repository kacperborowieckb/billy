import { jsonSchema, tool } from "ai";
import type { Tool, ToolApprovalStatus } from "ai";
import { Effect } from "effect";

import { blockedCallReason } from "../approval/tool-gate.ts";
import { runToolEffect } from "./run-tool-effect.ts";
import type { ReviewedCall } from "./tool-approval.ts";
import { ToolFailed } from "./tool-failed.ts";
import type { ToolDeclaration, ToolHost } from "./tool-host.ts";

export type RunHostEffect = <Output>(
  effect: Effect.Effect<Output>
) => Promise<Output>;

const errorReadingAs = (text: string) =>
  Object.assign(new Error(text), { name: "" });

const decodedByHost = (
  { name, inputSchema }: ToolDeclaration,
  host: ToolHost,
  runPromise: RunHostEffect
) =>
  jsonSchema<unknown>(inputSchema, {
    validate: async (input) => {
      const decoded = await runPromise(
        host.decodeInput({ toolName: name, input })
      );
      return decoded.success
        ? { success: true, value: decoded.value }
        : { success: false, error: errorReadingAs(decoded.error) };
    },
  });

const deferralOf = ({ deferred }: ToolDeclaration) =>
  deferred === true
    ? { providerOptions: { anthropic: { deferLoading: true } } }
    : {};

const aiSdkToolOf = (
  declaration: ToolDeclaration,
  host: ToolHost,
  runPromise: RunHostEffect
): Tool => {
  const { name, description, execution } = declaration;
  const deferral = deferralOf(declaration);
  const runTool = runToolEffect(runPromise);
  if (execution === "blocked") {
    return tool<unknown, unknown, Record<string, unknown>>({
      description,
      ...deferral,
      inputSchema: jsonSchema<unknown>(declaration.inputSchema),
      execute: () =>
        runTool(Effect.fail(new ToolFailed({ message: blockedCallReason }))),
    });
  }
  const inputSchema = decodedByHost(declaration, host, runPromise);
  if (execution === "ends_loop") {
    return tool<unknown, unknown, Record<string, unknown>>({
      description,
      ...deferral,
      inputSchema,
      outputSchema: jsonSchema<unknown>({}),
    });
  }
  return tool<unknown, unknown, Record<string, unknown>>({
    description,
    ...deferral,
    inputSchema,
    execute: (input, { toolCallId, messages }) =>
      runTool(
        host.run({
          toolName: name,
          toolCallId,
          input,
          modelStepKey: messages.length,
        })
      ),
  });
};

export const aiSdkToolsOf = (
  declarations: readonly ToolDeclaration[],
  host: ToolHost,
  runPromise: RunHostEffect
): Record<string, Tool> =>
  Object.fromEntries(
    declarations.map((declaration) => [
      declaration.name,
      aiSdkToolOf(declaration, host, runPromise),
    ])
  );

export const toolApprovalOf =
  (host: ToolHost, runPromise: RunHostEffect) =>
  ({
    toolCall: { toolCallId, toolName, input },
  }: {
    readonly toolCall: ReviewedCall;
  }): Promise<ToolApprovalStatus> =>
    runPromise(host.approvalStatusOf({ toolCallId, toolName, input }));

export const inputChoicesOf = (
  declarations: readonly ToolDeclaration[],
  host: ToolHost,
  runPromise: RunHostEffect
) => {
  const runTool = runToolEffect(runPromise);
  return Object.fromEntries(
    declarations
      .filter(({ choosesInput }) => choosesInput)
      .map(({ name }) => [
        name,
        (input: unknown) =>
          runTool(host.chooseInput({ toolName: name, input })),
      ])
  );
};

const anyBlockedInput = "{}";

export const blockedCallReachingTheGate = (
  declarations: readonly ToolDeclaration[]
) => {
  const blockedNames = new Set(
    declarations
      .filter(({ execution }) => execution === "blocked")
      .map(({ name }) => name)
  );
  return <Call extends { readonly toolName: string; readonly input: string }>({
    toolCall,
  }: {
    readonly toolCall: Call;
  }): Promise<Call | null> =>
    Promise.resolve(
      blockedNames.has(toolCall.toolName)
        ? { ...toolCall, input: anyBlockedInput }
        : null
    );
};
