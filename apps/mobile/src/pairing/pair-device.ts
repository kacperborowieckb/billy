import type { Pairing } from "@repo/contracts/device-socket";
import {
  deviceNameMaxLength,
  PairAnswerSchema,
  pairPath,
} from "@repo/contracts/pairing";
import type { PairingTarget } from "@repo/contracts/pairing";
import { Option, Schema } from "effect";
import Constants from "expo-constants";

export type PairResult =
  | { readonly kind: "paired"; readonly pairing: Pairing }
  | { readonly kind: "refused"; readonly message: string };

const fallbackDeviceName = "iPhone";

const deviceName = () =>
  (Constants.deviceName ?? fallbackDeviceName).slice(0, deviceNameMaxLength) ||
  fallbackDeviceName;

const refusalMessages = {
  invalid_request: "This pairing code is not valid. Ask for a new one.",
  code_refused:
    "This pairing code is wrong, used, or expired. Ask for a new one.",
  too_many_attempts: "Too many tries. Wait a minute, then try again.",
} as const;

const unreachable: PairResult = {
  kind: "refused",
  message: "Billy did not answer. Check the network and try again.",
};

const wasRedirected = (response: Response, requestedUrl: string) =>
  response.redirected ||
  (response.url !== "" &&
    response.url.toLowerCase() !== requestedUrl.toLowerCase());

const readAnswer = async (response: Response) => {
  const body: unknown = await response.json().catch(() => null);
  return Schema.decodeUnknownOption(PairAnswerSchema)(body);
};

export const pairDevice = async ({
  instanceUrl,
  code,
}: PairingTarget): Promise<PairResult> => {
  const pairUrl = `${instanceUrl}${pairPath}`;
  const response = await fetch(pairUrl, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, deviceName: deviceName() }),
  }).catch(() => null);
  if (response === null || wasRedirected(response, pairUrl)) {
    return unreachable;
  }
  const answer = await readAnswer(response);
  if (Option.isNone(answer)) {
    return unreachable;
  }
  return "refusal" in answer.value
    ? { kind: "refused", message: refusalMessages[answer.value.refusal] }
    : { kind: "paired", pairing: { instanceUrl, ...answer.value } };
};
