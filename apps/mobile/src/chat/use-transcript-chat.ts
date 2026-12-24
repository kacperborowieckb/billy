import type { Pairing, ServerFrame } from "@repo/contracts/device-socket";
import { clientMessageIdOf } from "@repo/contracts/transcript";
import type {
  DocumentFrame,
  PageFrame,
  PageRead,
} from "@repo/contracts/transcript";
import * as Crypto from "expo-crypto";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useDeviceSocket } from "../pairing/use-device-socket";
import {
  noPresses,
  noUntickedLines,
  unstoredPresses,
  withLineToggled,
  withPress,
  withPressAnswered,
  withPressStored,
} from "./approval-state";
import type { ApprovalPresses, NewPress, PressAction } from "./approval-state";
import { removeStoredFiles } from "./attachment-store";
import { startCursorOf, transcriptOfCache } from "./cached-transcript";
import type { ReplyTarget } from "./messages";
import { droppedStoredNames } from "./pending-messages";
import type { PhoneCache } from "./phone-cache";
import {
  withChatOpened,
  withChatSeen,
  withOwnerSent,
  withSyncSettled,
} from "./read-marker";
import { idleSync, syncDone, syncWanted } from "./sync-gate";
import type { SyncGate } from "./sync-gate";
import {
  isPageOfReplacedTranscript,
  replacedRevisionOf,
  withTranscriptRevision,
} from "./transcript-revision";
import {
  emptyTranscript,
  followUpRead,
  isSyncRead,
  newBillyTexts,
  newestItem,
  olderRead,
  samePending,
  sendTextFrameOf,
  syncRead,
  unsentTexts,
  withConnectionOpened,
  withOlderRead,
  withPage,
  withPendingMessage,
  withTextStored,
} from "./transcript-state";
import type {
  NewPendingMessage,
  BillyTextItem,
  TranscriptState,
} from "./transcript-state";
import { useFileSends } from "./use-file-sends";
import { useReadMarker } from "./use-read-marker";
import { useScreenData } from "./use-screen-data";
import { useTypingSignal } from "./use-typing-signal";
import { useUndoPresses } from "./use-undo-presses";

const documentWaitMillis = 10_000;

const newClientMessageId = () =>
  clientMessageIdOf(Date.now(), Crypto.getRandomValues(new Uint8Array(10)));

interface ChatSurroundings {
  readonly chatVisible: boolean;
  readonly onBillyWrote: (item: BillyTextItem) => void;
  readonly onRevoked: () => void;
}

export const useTranscriptChat = (
  pairing: Pairing | undefined,
  cache: PhoneCache | undefined,
  { chatVisible, onBillyWrote, onRevoked }: ChatSurroundings
) => {
  const [state, setState] = useState<TranscriptState>(emptyTranscript);
  const current = useRef<TranscriptState>(state);
  const syncGate = useRef<SyncGate>(idleSync);
  const [presses, setPresses] = useState<ApprovalPresses>(noPresses);
  const currentPresses = useRef<ApprovalPresses>(noPresses);
  const [untickedLines, setUntickedLines] = useState(noUntickedLines);
  const typing = useTypingSignal();
  const documentWaiters = useRef(
    new Map<string, (document: DocumentFrame | undefined) => void>()
  );

  const settleDocument = (itemId: string, document?: DocumentFrame) => {
    documentWaiters.current.get(itemId)?.(document);
    documentWaiters.current.delete(itemId);
  };
  const readMarker = useReadMarker(cache);
  const [startedCache, setStartedCache] = useState<PhoneCache | undefined>(
    undefined
  );
  const isReady = cache !== undefined && startedCache === cache;
  const chatSeen = isReady && chatVisible;
  const wasSeen = useRef(false);
  const newestCursor = newestItem(state)?.cursor;

  useEffect(() => {
    if (cache === undefined) {
      return;
    }
    current.current = transcriptOfCache(cache.opened.transcript);
    syncGate.current = idleSync;
    setState(current.current);
    readMarker.start(cache);
    wasSeen.current = false;
    setStartedCache(cache);
  }, [cache, readMarker.start]);

  const keepInCache = (before: TranscriptState, after: TranscriptState) => {
    const replacedRevision = replacedRevisionOf(before, after);
    if (replacedRevision !== undefined) {
      cache?.replaceTranscript(replacedRevision);
    }
    if (!samePending(before.pending, after.pending)) {
      cache?.keepOutbox(after.pending);
    }
    removeStoredFiles(droppedStoredNames(before.pending, after.pending));
    if (before.earlierMessagesInTelegram !== after.earlierMessagesInTelegram) {
      cache?.keepEarlierMessagesInTelegram(after.earlierMessagesInTelegram);
    }
    const start = startCursorOf(after);
    if (start !== undefined && start !== startCursorOf(before)) {
      cache?.keepTranscriptStart(start);
    }
  };

  const update = (change: (transcript: TranscriptState) => TranscriptState) => {
    const before = current.current;
    current.current = change(before);
    keepInCache(before, current.current);
    setState(current.current);
  };

  const updatePresses = (
    change: (presses: ApprovalPresses) => ApprovalPresses
  ) => {
    currentPresses.current = change(currentPresses.current);
    setPresses(currentPresses.current);
  };

  const sendPress = ({
    pressId,
    itemId,
    pendingApprovalId,
    action,
  }: NewPress) => {
    socket.send({
      _tag: "PressApproval",
      pressId,
      itemId,
      pendingApprovalId,
      answer: action.answer,
      ...(action.choice === undefined ? {} : { choice: action.choice }),
      ...(action.selection === undefined
        ? {}
        : { selection: action.selection }),
    });
  };

  const showApprovalDetails = (pendingApprovalId: string) => {
    socket.send({
      _tag: "ShowApprovalDetails",
      pressId: newClientMessageId(),
      pendingApprovalId,
    });
  };

  const sendUnstoredPresses = () => {
    for (const press of unstoredPresses(currentPresses.current)) {
      sendPress(press);
    }
    undo.sendUnstored();
  };

  const sendUnstoredTexts = () => {
    for (const frame of unsentTexts(current.current)) {
      socket.send(frame);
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

  const endSync = () => {
    const { gate, sendsAgain } = syncDone(syncGate.current);
    syncGate.current = gate;
    if (sendsAgain) {
      sendSyncRead(syncRead(current.current));
      return;
    }
    readMarker.update((marker) =>
      withSyncSettled(marker, current.current.items)
    );
  };

  const continueSync = (page: PageFrame) => {
    const next = followUpRead(page);
    if (next === undefined) {
      endSync();
      return;
    }
    sendSyncRead(next);
  };

  const takePage = (page: PageFrame) => {
    if (isPageOfReplacedTranscript(current.current, page)) {
      if (isSyncRead(page.read)) {
        endSync();
      }
      return;
    }
    const billyWrote = newBillyTexts(current.current, page).at(-1);
    cache?.keepItems(page.items);
    update((transcript) => withPage(transcript, page));
    typing.stopWhenAnswered(page);
    if (billyWrote !== undefined) {
      onBillyWrote(billyWrote);
    }
    if (isSyncRead(page.read)) {
      continueSync(page);
    }
  };

  const answerFrame = (frame: ServerFrame) => {
    switch (frame._tag) {
      case "Connected": {
        update((transcript) => withConnectionOpened(transcript, frame));
        syncGate.current = idleSync;
        requestSync();
        sendUnstoredTexts();
        sendUnstoredPresses();
        screenData.view.readProgress();
        break;
      }
      case "TranscriptChanged": {
        update((transcript) =>
          withTranscriptRevision(transcript, frame.transcriptRevision)
        );
        requestSync();
        screenData.view.readProgress();
        break;
      }
      case "Grants":
      case "Progress": {
        screenData.take(frame);
        break;
      }
      case "Page": {
        takePage(frame);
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
      case "Document": {
        settleDocument(frame.itemId, frame);
        break;
      }
      case "NoDocument": {
        settleDocument(frame.itemId);
        break;
      }
      case "PressStored": {
        updatePresses((shown) => withPressStored(shown, frame.pressId));
        undo.markStored(frame.pressId);
        break;
      }
      case "PressAnswered": {
        updatePresses((shown) =>
          withPressAnswered(shown, frame.pressId, frame.notice)
        );
        undo.markAnswered(frame.pressId, frame.notice);
        break;
      }
      case "Pong":
      case "DeviceRevoked": {
        break;
      }
      default: {
        return frame satisfies never;
      }
    }
  };

  const socket = useDeviceSocket(
    isReady ? pairing : undefined,
    answerFrame,
    onRevoked
  );

  const screenData = useScreenData(cache, socket.send);

  const sendFile = useFileSends({
    pairing: isReady ? pairing : undefined,
    connected: socket.status === "connected",
    pending: state.pending,
    newClientMessageId,
    update,
    onSent: () => readMarker.update(withOwnerSent),
  });

  const undo = useUndoPresses(socket.send, newClientMessageId);

  const openChat = useEffectEvent(() => {
    readMarker.update(withChatOpened);
    if (syncGate.current === idleSync && socket.status !== "connecting") {
      readMarker.update((marker) =>
        withSyncSettled(marker, current.current.items)
      );
    }
  });

  useEffect(() => {
    if (chatSeen && !wasSeen.current) {
      openChat();
    }
    wasSeen.current = chatSeen;
  }, [chatSeen]);

  useEffect(() => {
    if (chatSeen) {
      readMarker.update((marker) => withChatSeen(marker, newestCursor));
    }
  }, [chatSeen, newestCursor, readMarker.update]);

  const sendText = (text: string, replyTarget?: ReplyTarget) => {
    const pendingText: NewPendingMessage = {
      clientMessageId: newClientMessageId(),
      text,
      ...(replyTarget === undefined ? {} : { replyTarget }),
    };
    update((transcript) => withPendingMessage(transcript, pendingText));
    readMarker.update(withOwnerSent);
    socket.send(sendTextFrameOf(pendingText));
  };

  const pressApproval = (
    itemId: string,
    pendingApprovalId: string,
    action: PressAction
  ) => {
    const press = {
      pressId: newClientMessageId(),
      itemId,
      pendingApprovalId,
      action,
    };
    updatePresses((shown) => withPress(shown, press));
    sendPress(press);
  };

  const toggleLine = (pendingApprovalId: string, lineIndex: number) => {
    setUntickedLines((unticked) =>
      withLineToggled(unticked, pendingApprovalId, lineIndex)
    );
  };

  const readOlder = () => {
    const pageRead = olderRead(current.current);
    if (pageRead !== undefined && socket.send(pageRead)) {
      update(withOlderRead);
    }
  };

  const readDocument = (
    itemId: string,
    onAnswer: (document: DocumentFrame | undefined) => void
  ) => {
    settleDocument(itemId);
    if (!socket.send({ _tag: "ReadDocument", itemId })) {
      onAnswer(undefined);
      return;
    }
    const timer = setTimeout(() => settleDocument(itemId), documentWaitMillis);
    documentWaiters.current.set(itemId, (document) => {
      clearTimeout(timer);
      onAnswer(document);
    });
  };

  return {
    isReady,
    status: socket.status,
    transcript: state,
    pages: cache?.pages,
    unreadAfter: readMarker.marker.unreadAfter,
    isTyping: typing.isTyping,
    presses,
    sendText,
    sendFile,
    pressApproval,
    untickedLines,
    toggleLine,
    undoPresses: undo.presses,
    pressUndo: undo.press,
    showApprovalDetails,
    readOlder,
    readDocument,
    ...screenData.view,
  };
};

export type TranscriptChat = ReturnType<typeof useTranscriptChat>;
