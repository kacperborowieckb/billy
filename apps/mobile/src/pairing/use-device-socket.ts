import {
  clientFrameText,
  deviceAuthorizationOf,
  deviceRevokedCloseCode,
  serverFrameOfText,
  socketUrlOf,
} from "@repo/contracts/device-socket";
import type {
  ClientFrame,
  Pairing,
  ServerFrame,
} from "@repo/contracts/device-socket";
import { Option } from "effect";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { isRevoked } from "./devices";

export type SocketStatus = "connecting" | "connected" | "offline";

const firstRetryMilliseconds = 2000;

const longestRetryMilliseconds = 30_000;

const retryDelayOf = (failures: number) =>
  Math.min(firstRetryMilliseconds * 2 ** failures, longestRetryMilliseconds);

type WebSocketWithHeaders = new (
  url: string,
  protocols: null,
  options: { readonly headers: Readonly<Record<string, string>> }
) => WebSocket;

const ReactNativeWebSocket = WebSocket as unknown as WebSocketWithHeaders;

const openSocket = (pairing: Pairing) =>
  new ReactNativeWebSocket(socketUrlOf(pairing.instanceUrl), null, {
    headers: { Authorization: deviceAuthorizationOf(pairing) },
  });

export const useDeviceSocket = (
  pairing: Pairing | undefined,
  onFrame: (frame: ServerFrame) => void,
  onRevoked: () => void
) => {
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const openSocketRef = useRef<WebSocket | undefined>(undefined);
  const handleFrame = useEffectEvent(onFrame);
  const handleRevoked = useEffectEvent(onRevoked);

  const send = useCallback((frame: ClientFrame) => {
    const socket = openSocketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) {
      return false;
    }
    socket.send(clientFrameText(frame));
    return true;
  }, []);

  useEffect(() => {
    if (pairing === undefined) {
      return;
    }
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;

    const revoked = () => {
      stopped = true;
      clearTimeout(retry);
      handleRevoked();
    };

    const retryLater = () => {
      setStatus("offline");
      retry = setTimeout(connect, retryDelayOf(failures));
      failures += 1;
    };

    const retryUnlessRevoked = async () => {
      const refused = await isRevoked(pairing);
      if (stopped) {
        return;
      }
      if (refused) {
        revoked();
        return;
      }
      retryLater();
    };

    const connect = () => {
      setStatus("connecting");
      const opened = openSocket(pairing);
      let wasConnected = false;
      socket = opened;
      opened.addEventListener("message", ({ data }) => {
        Option.map(serverFrameOfText(data), (frame) => {
          if (frame._tag === "DeviceRevoked") {
            revoked();
            return;
          }
          if (frame._tag === "Connected") {
            failures = 0;
            wasConnected = true;
            openSocketRef.current = opened;
            setStatus("connected");
          }
          handleFrame(frame);
        });
      });
      opened.addEventListener("close", ({ code }) => {
        if (openSocketRef.current === opened) {
          openSocketRef.current = undefined;
        }
        if (stopped) {
          return;
        }
        if (code === deviceRevokedCloseCode) {
          revoked();
          return;
        }
        if (wasConnected) {
          retryLater();
          return;
        }
        setStatus("offline");
        retryUnlessRevoked();
      });
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [pairing]);

  return { status, send };
};
