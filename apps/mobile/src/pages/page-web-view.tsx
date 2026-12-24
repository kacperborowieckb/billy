import {
  appPageEventOf,
  appPageListener,
  isLinkOfSources,
  livePageDocument,
  showSourcesScript,
  staysInThePage,
} from "@repo/billy-page/app-page";
import type { LastPageValues } from "@repo/contracts/billy-page";
import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import { Linking, useColorScheme, useWindowDimensions } from "react-native";
import { WebView } from "react-native-webview";
import type { WebViewMessageEvent } from "react-native-webview";

import { useColors } from "../theme/theme";

const everyAddressReachesTheGuard = ["*"];

interface PageAppearance {
  readonly theme: "light" | "dark";
  readonly textScale: number;
}

const PageDocument = ({
  drawing,
  appearance,
  onStopped,
}: {
  drawing: LastPageValues["drawing"];
  appearance: PageAppearance;
  onStopped: () => void;
}) => {
  const colors = useColors();
  const webView = useRef<ComponentRef<typeof WebView>>(null);
  const [html] = useState(() => livePageDocument(drawing, appearance));
  const [isDrawn, setIsDrawn] = useState(false);
  const { sources } = drawing;

  useEffect(() => {
    if (isDrawn) {
      webView.current?.injectJavaScript(showSourcesScript(sources));
    }
  }, [isDrawn, sources]);

  const answerPage = async ({ nativeEvent }: WebViewMessageEvent) => {
    const event = appPageEventOf(nativeEvent.data);
    if (event?._tag === "PageDrawn") {
      setIsDrawn(true);
    }
    if (event?._tag === "OpenLink" && isLinkOfSources(sources, event.url)) {
      await Linking.openURL(event.url);
    }
  };

  return (
    <WebView
      ref={webView}
      source={{ html }}
      originWhitelist={everyAddressReachesTheGuard}
      onShouldStartLoadWithRequest={({ url }) => staysInThePage(url)}
      injectedJavaScriptBeforeContentLoaded={appPageListener}
      onMessage={answerPage}
      onContentProcessDidTerminate={onStopped}
      incognito
      cacheEnabled={false}
      allowsLinkPreview={false}
      dataDetectorTypes="none"
      mediaCapturePermissionGrantType="deny"
      scrollEnabled={false}
      style={{ flex: 1, backgroundColor: colors.surface }}
    />
  );
};

export const PageWebView = ({ page }: { page: LastPageValues }) => {
  const scheme = useColorScheme();
  const { fontScale } = useWindowDimensions();
  const [stops, setStops] = useState(0);
  const { version, drawing } = page;
  const appearance: PageAppearance = {
    theme: scheme === "dark" ? "dark" : "light",
    textScale: fontScale,
  };
  return (
    <PageDocument
      key={JSON.stringify([
        page.pageId,
        version,
        drawing.name,
        drawing.locale,
        drawing.timeZone,
        appearance,
        stops,
      ])}
      drawing={drawing}
      appearance={appearance}
      onStopped={() => setStops((count) => count + 1)}
    />
  );
};
