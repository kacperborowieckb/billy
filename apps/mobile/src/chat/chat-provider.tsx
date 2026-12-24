import type { DeviceId } from "@repo/contracts/pairing";
import { router, usePathname } from "expo-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import type { ReactNode } from "react";
import { AppState, View } from "react-native";

import { usePairing } from "../pairing/pairing-provider";
import { BillyWroteBanner } from "./billy-wrote-banner";
import { openPhoneCache } from "./phone-cache";
import type { PhoneCache } from "./phone-cache";
import { openPhoneCacheDatabase } from "./phone-cache-database";
import { ReplyTargetProvider } from "./reply-target";
import type { BillyTextItem } from "./transcript-state";
import { useTranscriptChat } from "./use-transcript-chat";
import type { TranscriptChat } from "./use-transcript-chat";

const chatPath = "/";

const ChatContext = createContext<TranscriptChat | undefined>(undefined);

export const useChat = () => useContext(ChatContext);

const useAppIsActive = () => {
  const [isActive, setIsActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setIsActive(state === "active")
    );
    return () => subscription.remove();
  }, []);
  return isActive;
};

const usePhoneCache = (deviceId: DeviceId | undefined) => {
  const [cache, setCache] = useState<PhoneCache | undefined>(undefined);
  useEffect(() => {
    setCache(undefined);
    if (deviceId === undefined) {
      return;
    }
    let stopped = false;
    const open = async () => {
      const opened = await openPhoneCache(
        openPhoneCacheDatabase,
        deviceId,
        () => new Date()
      );
      if (!stopped) {
        setCache(opened);
      }
    };
    open();
    return () => {
      stopped = true;
    };
  }, [deviceId]);
  return cache;
};

const useBillyWroteBanner = (chatVisible: boolean) => {
  const [banner, setBanner] = useState<BillyTextItem | undefined>(undefined);
  const hide = useCallback(() => setBanner(undefined), []);

  useEffect(() => {
    if (chatVisible) {
      hide();
    }
  }, [chatVisible, hide]);

  const show = (message: BillyTextItem) => {
    if (!chatVisible) {
      setBanner(message);
    }
  };

  return { banner, show, hide };
};

export const ChatProvider = ({ children }: { children: ReactNode }) => {
  const { state, endPairing } = usePairing();
  const pairing = state.status === "paired" ? state.pairing : undefined;
  const cache = usePhoneCache(pairing?.deviceId);
  const isOnChat = usePathname() === chatPath;
  const appIsActive = useAppIsActive();
  const chatVisible = isOnChat && appIsActive;
  const banner = useBillyWroteBanner(chatVisible);
  const chat = useTranscriptChat(pairing, cache, {
    chatVisible,
    onBillyWrote: banner.show,
    onRevoked: endPairing,
  });

  const openChat = () => {
    banner.hide();
    router.dismissTo(chatPath);
  };

  return (
    <ChatContext.Provider value={chat.isReady ? chat : undefined}>
      <View style={{ flex: 1 }}>
        <ReplyTargetProvider deviceId={pairing?.deviceId}>
          {children}
        </ReplyTargetProvider>
        {banner.banner === undefined ? null : (
          <BillyWroteBanner
            message={banner.banner}
            onOpen={openChat}
            onHide={banner.hide}
          />
        )}
      </View>
    </ChatContext.Provider>
  );
};
