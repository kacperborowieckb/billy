import { deviceAuthorizationOf } from "@repo/contracts/device-socket";
import type { Pairing } from "@repo/contracts/device-socket";
import {
  OwnerProofTokenAnswerSchema,
  ownerProofPageUrlOf,
  ownerProofTokenPath,
} from "@repo/contracts/owner-proof";
import type {
  OwnerProofEdgePath,
  OwnerProofTokenRefusal,
} from "@repo/contracts/owner-proof";
import { Option, Schema } from "effect";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

export type OwnerProofLinkResult =
  | { readonly kind: "opened" }
  | { readonly kind: "refused"; readonly message: string };

const refusalMessages: Record<OwnerProofTokenRefusal["refusal"], string> = {
  invalid_request: "This button does not work in the app. Ask Billy again.",
  not_an_owner_proof_page:
    "This button does not work in the app. Ask Billy again.",
  too_many_attempts: "Too many tries. Wait a minute, then try again.",
  unavailable: "Billy cannot open this page now. Try again later.",
};

const unreachable: OwnerProofLinkResult = {
  kind: "refused",
  message: "Billy did not answer. Check the network and try again.",
};

const notPaired: OwnerProofLinkResult = {
  kind: "refused",
  message: "This iPhone is not connected to Billy anymore.",
};

const requestToken = async (pairing: Pairing, edgePath: OwnerProofEdgePath) => {
  const tokenUrl = `${pairing.instanceUrl}${ownerProofTokenPath}`;
  const response = await fetch(tokenUrl, {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: deviceAuthorizationOf(pairing),
    },
    body: JSON.stringify({ edgePath }),
  }).catch(() => null);
  if (response === null) {
    return;
  }
  if (response.status === 401 || response.status === 403) {
    return notPaired;
  }
  const body: unknown = await response.json().catch(() => null);
  return Option.getOrUndefined(
    Schema.decodeUnknownOption(OwnerProofTokenAnswerSchema)(body)
  );
};

export const openOwnerProofLink = async (
  pairing: Pairing,
  edgePath: OwnerProofEdgePath
): Promise<OwnerProofLinkResult> => {
  const answer = await requestToken(pairing, edgePath);
  if (answer === undefined) {
    return unreachable;
  }
  if ("kind" in answer) {
    return answer;
  }
  if ("refusal" in answer) {
    return { kind: "refused", message: refusalMessages[answer.refusal] };
  }
  await WebBrowser.openAuthSessionAsync(
    ownerProofPageUrlOf(pairing.instanceUrl, edgePath, answer.token),
    Linking.createURL("/")
  );
  return { kind: "opened" };
};
