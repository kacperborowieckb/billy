import type { FakeModelCall } from "./fake-model-call.ts";

const anthropicCallLine = (call: FakeModelCall) =>
  `Anthropic API call: model ${call.model}, version ${call.anthropicVersion ?? "missing"}, gateway ${call.gatewayId ?? "none"}, metadata ${call.metadata ?? "none"}`;

const gatewayCallLine = (call: FakeModelCall) =>
  `AI Gateway call: gateway ${call.gatewayId ?? "missing"}, metadata ${call.metadata ?? "missing"}, collect log payload ${call.collectLogPayload ?? "missing"}, skip cache ${call.skipCache ?? "missing"}, session affinity ${call.sessionAffinity ?? "missing"}`;

export const modelCallLine = (call: FakeModelCall) =>
  call.api === "Anthropic API"
    ? anthropicCallLine(call)
    : gatewayCallLine(call);
