import { ScrollView } from "react-native";

import { ToastProvider } from "../src/blocks/toast";
import {
  ChoiceShowcase,
  ItemRowShowcase,
  SourceShowcase,
} from "../src/lab/block-showcases-a";
import {
  AskShowcase,
  MetricShowcase,
  PreviewShowcase,
  ToastShowcase,
} from "../src/lab/block-showcases-b";
import { BriefCard } from "../src/lab/brief-card";
import { MemoryChips } from "../src/lab/memory-chips";
import { OpenLoops } from "../src/lab/open-loops";
import { ProactivityControl } from "../src/lab/proactivity-control";
import { ProposalTimeline } from "../src/lab/proposal-timeline";
import { ReceiptCard } from "../src/lab/receipt-card";
import { TalkOrb } from "../src/lab/talk-orb";
import { tokens, useColors } from "../src/theme/theme";

export default function LabScreen() {
  const colors = useColors();
  return (
    <ToastProvider>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: colors["surface-sunken"] }}
        contentContainerStyle={{
          padding: tokens.space["space-4"],
          gap: tokens.space["space-5"],
          paddingBottom: tokens.space["space-8"],
        }}
      >
        <BriefCard />
        <ProposalTimeline />
        <OpenLoops />
        <ReceiptCard />
        <MemoryChips />
        <ProactivityControl />
        <TalkOrb />
        <ItemRowShowcase />
        <ChoiceShowcase />
        <SourceShowcase />
        <AskShowcase />
        <PreviewShowcase />
        <MetricShowcase />
        <ToastShowcase />
      </ScrollView>
    </ToastProvider>
  );
}
