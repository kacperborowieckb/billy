import { Redirect, useLocalSearchParams } from "expo-router";

import { usePairing } from "../src/pairing/pairing-provider";

const linkOfParams = ({
  instance,
  code,
}: {
  readonly instance?: string | string[];
  readonly code?: string | string[];
}) =>
  typeof instance === "string" && typeof code === "string"
    ? `billy://pair?${new URLSearchParams({ instance, code })}`
    : undefined;

export default function PairLink() {
  const params = useLocalSearchParams<{ instance?: string; code?: string }>();
  const { state } = usePairing();
  if (state.status === "loading") {
    return null;
  }
  const link = linkOfParams(params);
  if (state.status === "paired" || link === undefined) {
    return <Redirect href="/" />;
  }
  return <Redirect href={{ pathname: "/connect", params: { link } }} />;
}
