import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import { useState } from "react";

import { byteSizeOf } from "./attachment-store";
import type { PickedAttachment } from "./pending-file";

const meterIntervalMilliseconds = 80;
const millisecondsPerSecond = 1000;

export const useVoiceRecorder = () => {
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const state = useAudioRecorderState(recorder, meterIntervalMilliseconds);
  const [isRecording, setIsRecording] = useState(false);

  const start = async () => {
    const permission = await AudioModule.requestRecordingPermissionsAsync();
    if (!permission.granted) {
      return;
    }
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
    await recorder.prepareToRecordAsync();
    recorder.record();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setIsRecording(true);
  };

  const finish = async (): Promise<PickedAttachment | null> => {
    const durationSeconds = state.durationMillis / millisecondsPerSecond;
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false });
    setIsRecording(false);
    if (!recorder.uri) {
      return null;
    }
    return {
      uri: recorder.uri,
      name: "Voice memo",
      mediaType: "audio/mp4",
      byteSize: byteSizeOf(recorder.uri),
      recordedByOwner: true,
      durationSeconds,
    };
  };

  const cancel = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await finish();
  };

  return {
    isRecording,
    durationSeconds: state.durationMillis / millisecondsPerSecond,
    meteringDecibels: state.metering,
    start,
    finish,
    cancel,
  };
};
