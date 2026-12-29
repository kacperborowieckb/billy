import {
  appearanceInTelegram,
  tellTelegram,
} from "../telegram/telegram-app.ts";
import { liveRequests } from "./live-requests.ts";
import { liveScreen, onStop } from "./live-screen.ts";
import { startLiveWatch } from "./live-watch.ts";

const refusedWords =
  "This view does not open here. Tap Show me in your own chat with Billy.";

const open = () => {
  const { theme } = appearanceInTelegram();
  if (theme !== undefined) {
    document.documentElement.dataset["theme"] = theme;
  }
  tellTelegram("web_app_ready");
  tellTelegram("web_app_expand");
  tellTelegram("web_app_setup_swipe_behavior", { allow_vertical_swipe: false });
  const watch = startLiveWatch({
    screen: liveScreen,
    requests: liveRequests,
    refusedWords,
  });
  onStop(watch.stop);
  document.addEventListener("visibilitychange", () => {
    watch.setVisible(!document.hidden);
  });
};

open();
