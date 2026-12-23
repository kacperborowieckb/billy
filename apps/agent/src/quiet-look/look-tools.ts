import type { ToolApprovalStatus } from "ai";
import { Effect, Option } from "effect";

import type { TurnTrust } from "../approval/turn-trust.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { NamedInput, ToolHost } from "../model-gateway/tool-host.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";

export const lookOnlyReadsReason =
  "A Quiet Look only reads, so code refused this call. Put a draft in the result instead.";

interface LookToolScope {
  readonly eventId: string;
  readonly usesWeb: boolean;
}

export const lookToolsOf = (
  services: OwnerMessageToolServices,
  { eventId, usesWeb }: LookToolScope
) =>
  toolsOfRun({
    facts: usesWeb ? runFacts.quietLook : runFacts.quietLookWithoutWeb,
    eventId,
    services,
    burst: Option.none(),
    answeredBurst: Option.none(),
  });

const refusedStatus: ToolApprovalStatus = {
  type: "denied",
  reason: lookOnlyReadsReason,
};

const onlyReading = (host: ToolHost, tools: AgentTools): ToolHost => {
  const reads = ({ toolName, input }: NamedInput) =>
    toolNamed(tools, toolName)?.callClassOf(input) === "Read";
  return {
    ...host,
    approvalStatusOf: (call) =>
      reads(call) ? host.approvalStatusOf(call) : Effect.succeed(refusedStatus),
    run: (call) =>
      reads(call)
        ? host.run(call)
        : Effect.fail(new ToolFailed({ message: lookOnlyReadsReason })),
  };
};

export const lookToolHost = ({
  tools,
  trust,
  deadlineAtMillis,
}: {
  readonly tools: AgentTools;
  readonly trust: TurnTrust;
  readonly deadlineAtMillis: number;
}) =>
  onlyReading(
    inProcessToolHost({
      tools,
      turnGate: { trust, approvalMode: "Unavailable" },
      deadlineAtMillis,
    }),
    tools
  );
