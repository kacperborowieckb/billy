import { BriefCard } from "../lab/brief-card";
import { MemoryChips } from "../lab/memory-chips";
import { OpenLoops } from "../lab/open-loops";
import { ProactivityControl } from "../lab/proactivity-control";
import { ProposalTimeline } from "../lab/proposal-timeline";
import { ReceiptCard } from "../lab/receipt-card";
import type { RichKind } from "./messages";

export const RichCard = ({ kind }: { kind: RichKind }) => {
  switch (kind) {
    case "brief": {
      return <BriefCard bare />;
    }
    case "proposal": {
      return <ProposalTimeline bare />;
    }
    case "openLoops": {
      return <OpenLoops bare />;
    }
    case "receipt": {
      return <ReceiptCard bare />;
    }
    case "memory": {
      return <MemoryChips bare />;
    }
    case "proactivity": {
      return <ProactivityControl bare />;
    }
    default: {
      return null;
    }
  }
};
