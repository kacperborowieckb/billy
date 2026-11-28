import { DateTime, Effect, Option } from "effect";

import { AllowRules } from "../approval/allow-rules.ts";
import type { PendingApproval } from "../approval/pending-approvals.ts";
import { mcpAllowRuleTargetOf } from "../mcp/mcp-allow-rule.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { Schedules } from "../schedule/schedules.ts";
import type { ApprovalAnsweredEvent } from "./inbox.ts";

export interface AnsweredApproval {
  readonly event: ApprovalAnsweredEvent;
  readonly approval: PendingApproval;
  readonly turnTools: Option.Option<AgentTools>;
  readonly allowRuleMillis: number;
}

export const applyAnswerToAllowRules = Effect.fnUntraced(
  function* applyAnswerToAllowRules({
    event,
    approval,
    turnTools,
    allowRuleMillis,
  }: AnsweredApproval) {
    const allowRules = yield* AllowRules;
    if (event.answer === "reject") {
      const target = mcpAllowRuleTargetOf(
        approval.toolName,
        approval.frozenInput
      );
      if (Option.isSome(target)) {
        yield* allowRules.endRejected(event.eventId, target.value);
      }
      return;
    }
    const subject = Option.isSome(turnTools)
      ? toolNamed(turnTools.value, approval.toolName)?.allowRuleSubjectOf(
          approval.frozenInput
        )
      : undefined;
    if (
      subject === undefined ||
      subject.fingerprint !== approval.allowRuleFingerprint
    ) {
      return;
    }
    yield* allowRules.start({
      eventId: event.eventId,
      allowRuleId: approval.pendingApprovalId,
      subject,
      expiresAt: DateTime.add(DateTime.makeUnsafe(event.receivedAt), {
        milliseconds: allowRuleMillis,
      }),
    });
    yield* (yield* Schedules).rearmWithoutFailing;
  }
);
