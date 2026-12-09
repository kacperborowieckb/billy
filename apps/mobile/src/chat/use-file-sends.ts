import type { Pairing } from "@repo/contracts/device-socket";
import type { ClientMessageId } from "@repo/contracts/transcript";
import { useEffect, useEffectEvent, useRef } from "react";
import { Alert } from "react-native";

import { keepAttachment } from "./attachment-store";
import type { ReplyTarget } from "./messages";
import type { PickedAttachment } from "./pending-file";
import { unstoredUploads } from "./pending-messages";
import type { PendingMessage, PendingUpload } from "./pending-messages";
import {
  withoutPending,
  withPendingMessage,
  withTextStored,
} from "./transcript-state";
import type { TranscriptState } from "./transcript-state";
import { uploadFile } from "./upload-file";

const retryMillis = 15_000;

interface FileSends {
  readonly pairing: Pairing | undefined;
  readonly connected: boolean;
  readonly pending: readonly PendingMessage[];
  readonly newClientMessageId: () => ClientMessageId;
  readonly update: (
    change: (transcript: TranscriptState) => TranscriptState
  ) => void;
  readonly onSent: () => void;
}

const useUploadsWhileConnected = ({
  pairing,
  connected,
  pending,
  update,
}: Pick<FileSends, "pairing" | "connected" | "pending" | "update">) => {
  const inFlight = useRef(new Set<ClientMessageId>());
  const waiting = unstoredUploads(pending)
    .map(({ clientMessageId }) => clientMessageId)
    .join(" ");

  const uploadOne = useEffectEvent(
    async (device: Pairing, upload: PendingUpload) => {
      const { clientMessageId } = upload;
      inFlight.current.add(clientMessageId);
      try {
        const result = await uploadFile(device, upload);
        if (result === "stored") {
          update((transcript) => withTextStored(transcript, clientMessageId));
        }
        if (result === "rejected") {
          update((transcript) => withoutPending(transcript, clientMessageId));
          Alert.alert("Billy could not take that file. Attach it again.");
        }
      } catch (error) {
        console.warn("The file was not uploaded", error);
      } finally {
        inFlight.current.delete(clientMessageId);
      }
    }
  );

  const uploadWaiting = useEffectEvent(() => {
    if (pairing === undefined) {
      return;
    }
    for (const upload of unstoredUploads(pending)) {
      if (!inFlight.current.has(upload.clientMessageId)) {
        uploadOne(pairing, upload);
      }
    }
  });

  useEffect(() => {
    if (!connected || waiting === "") {
      return;
    }
    uploadWaiting();
    const timer = setInterval(uploadWaiting, retryMillis);
    return () => clearInterval(timer);
  }, [connected, waiting]);
};

export const useFileSends = ({
  newClientMessageId,
  onSent,
  ...uploading
}: FileSends) => {
  useUploadsWhileConnected(uploading);

  return async (
    attachment: PickedAttachment,
    caption: string,
    replyTarget?: ReplyTarget
  ) => {
    const clientMessageId = newClientMessageId();
    const file = await keepAttachment(clientMessageId, attachment);
    uploading.update((transcript) =>
      withPendingMessage(transcript, {
        clientMessageId,
        text: caption,
        file,
        ...(replyTarget === undefined ? {} : { replyTarget }),
      })
    );
    onSent();
  };
};
