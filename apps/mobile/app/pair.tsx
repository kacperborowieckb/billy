import { PairingTargetSchema, pairingLinkOf } from "@repo/contracts/pairing";
import { Option, Schema } from "effect";
import { Redirect, useLocalSearchParams } from "expo-router";

import { usePairing } from "../src/pairing/pairing-provider";

const refusedLink = "billy://pair";

const decodeTarget = Schema.decodeUnknownOption(PairingTargetSchema);

const linkOfParams = ({
  instance,
  code,
}: {
  readonly instance?: string | string[];
  readonly code?: string | string[];
}) =>
  decodeTarget({ instanceUrl: instance, code }).pipe(
    Option.map(pairingLinkOf),
    Option.getOrElse(() => refusedLink)
  );

export default function PairLink() {
  const params = useLocalSearchParams<{ instance?: string; code?: string }>();
  const { state } = usePairing();
  if (state.status === "loading") {
    return null;
  }
  if (state.status === "paired") {
    return <Redirect href="/" />;
  }
  return (
    <Redirect
      href={{ pathname: "/connect", params: { link: linkOfParams(params) } }}
    />
  );
}
