import { Redirect, useLocalSearchParams } from "expo-router";

import { LiveView } from "../../src/live-view/live-view";
import { usePairing } from "../../src/pairing/pairing-provider";

export default function LiveViewScreen() {
  const { job: jobId } = useLocalSearchParams<{ job: string }>();
  const { state } = usePairing();
  if (state.status === "unpaired") {
    return <Redirect href="/connect" />;
  }
  return state.status === "paired" ? (
    <LiveView pairing={state.pairing} jobId={jobId} />
  ) : null;
}
