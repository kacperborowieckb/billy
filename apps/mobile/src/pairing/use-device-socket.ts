import {
  deviceAuthorizationOf,
  serverFrameOfText,
  socketUrlOf,
} from "@repo/contracts/device-socket";
import type { Pairing } from "@repo/contracts/device-socket";
import { Option } from "effect";
import { useEffect, useState } from "react";

export type SocketStatus = "connecting" | "connected" | "offline";

const firstRetryMilliseconds = 2000;

const longestRetryMilliseconds = 30_000;

const retryDelayOf = (failures: number) =>
  Math.min(firstRetryMilliseconds * 2 ** failures, longestRetryMilliseconds);

const isConnectedFrame = (data: unknown) =>
  Option.exists(serverFrameOfText(data), (frame) => frame._tag === "Connected");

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

export const useDeviceSocket = (pairing: Pairing) => {
  const [status, setStatus] = useState<SocketStatus>("connecting");

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;

    const connect = () => {
      setStatus("connecting");
      socket = openSocket(pairing);
      socket.addEventListener("message", ({ data }) => {
        if (isConnectedFrame(data)) {
          failures = 0;
          setStatus("connected");
        }
      });
      socket.addEventListener("close", () => {
        if (stopped) {
          return;
        }
        setStatus("offline");
        retry = setTimeout(connect, retryDelayOf(failures));
        failures += 1;
      });
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [pairing]);

  return status;
};
