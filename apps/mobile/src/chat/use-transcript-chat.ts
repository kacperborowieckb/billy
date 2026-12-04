import type { Pairing, ServerFrame } from "@repo/contracts/device-socket";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import type {
  PageFrame,
  PageRead,
  TranscriptCursor,
} from "@repo/contracts/transcript";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";

import { useDeviceSocket } from "../pairing/use-device-socket";
import {
  emptyTranscript,
  answersTyping,
  followUpRead,
  idleSync,
  isSyncRead,
  syncDone,
  syncWanted,
  olderRead,
  syncRead,
  withOlderRead,
  withPage,
  withConnectionOpened,
  withPendingText,
  withTextStored,
} from "./transcript-state";
import type { SyncGate, TranscriptState } from "./transcript-state";

const typingShownMillis = 6000;

const newClientMessageId = () =>
  clientMessageIdOf(Date.now(), Crypto.getRandomValues(new Uint8Array(10)));

const useTypingSignal = () => {
  const [isTyping, setIsTyping] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingAfter = useRef<TranscriptCursor | undefined>(undefined);

  const show = useCallback((afterCursor: TranscriptCursor | undefined) => {
    clearTimeout(timer.current);
    typingAfter.current = afterCursor;
    setIsTyping(true);
    timer.current = setTimeout(() => setIsTyping(false), typingShownMillis);
  }, []);

  const stopWhenAnswered = useCallback((page: PageFrame) => {
    if (answersTyping(page, typingAfter.current)) {
      clearTimeout(timer.current);
      setIsTyping(false);
    }
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  return { isTyping, show, stopWhenAnswered };
};

export const useTranscriptChat = (pairing: Pairing) => {
  const [state, setState] = useState<TranscriptState>(emptyTranscript);
  const current = useRef<TranscriptState>(emptyTranscript);
  const syncGate = useRef<SyncGate>(idleSync);
  const typing = useTypingSignal();

  const update = (change: (transcript: TranscriptState) => TranscriptState) => {
    current.current = change(current.current);
    setState(current.current);
  };

  const sendUnstoredTexts = () => {
    for (const { clientMessageId, text, stored } of current.current.pending) {
      if (!stored) {
        socket.send({ _tag: "SendText", clientMessageId, text });
      }
    }
  };

  const sendSyncRead = (pageRead: PageRead) => {
    if (!socket.send(pageRead)) {
      syncGate.current = idleSync;
    }
  };

  const requestSync = () => {
    const { gate, sends } = syncWanted(syncGate.current);
    syncGate.current = gate;
    if (sends) {
      sendSyncRead(syncRead(current.current));
    }
  };

  const continueSync = (page: PageFrame) => {
    const next = followUpRead(page);
    if (next !== undefined) {
      sendSyncRead(next);
      return;
    }
    const { gate, sendsAgain } = syncDone(syncGate.current);
    syncGate.current = gate;
    if (sendsAgain) {
      sendSyncRead(syncRead(current.current));
    }
  };

  const answerFrame = (frame: ServerFrame) => {
    switch (frame._tag) {
      case "Connected": {
        update(withConnectionOpened);
        syncGate.current = idleSync;
        requestSync();
        sendUnstoredTexts();
        break;
      }
      case "TranscriptChanged": {
        requestSync();
        break;
      }
      case "Page": {
        update((transcript) => withPage(transcript, frame));
        typing.stopWhenAnswered(frame);
        if (isSyncRead(frame.read)) {
          continueSync(frame);
        }
        break;
      }
      case "TextStored": {
        update((transcript) =>
          withTextStored(transcript, frame.clientMessageId)
        );
        break;
      }
      case "Typing": {
        typing.show(frame.afterCursor);
        break;
      }
      case "Pong": {
        break;
      }
      default: {
        return frame satisfies never;
      }
    }
  };

  const socket = useDeviceSocket(pairing, answerFrame);

  const sendText = (text: string) => {
    const clientMessageId = newClientMessageId();
    update((transcript) => withPendingText(transcript, clientMessageId, text));
    socket.send({ _tag: "SendText", clientMessageId, text });
  };

  const readOlder = () => {
    const pageRead = olderRead(current.current);
    if (pageRead !== undefined && socket.send(pageRead)) {
      update(withOlderRead);
    }
  };

  return {
    status: socket.status,
    transcript: state,
    isTyping: typing.isTyping,
    sendText,
    readOlder,
  };
};
