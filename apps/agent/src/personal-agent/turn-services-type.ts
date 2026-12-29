import type { Layer } from "effect";

import type { Reviewer } from "../auto-review/reviewer.ts";
import type { PagePictures } from "../billy-page/page-pictures.ts";
import type { BrowserEngine } from "../browser/browser-engine.ts";
import type { Channels } from "../channels/channels.ts";
import type { DeviceSockets } from "../display-transcript/device-sockets.ts";
import type { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import type { FileExtractor } from "../file/file-extractor.ts";
import type { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import type { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { PageReader } from "../page-read/page-reader.ts";
import type { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import type { AgentStorage } from "./agent-storage.ts";

export type TurnServices = Layer.Layer<
  | BrowserEngine
  | Channels
  | FileExtractor
  | McpHubPort
  | ModelGateway
  | OperatorMetrics
  | PagePictures
  | Redactor
  | Reviewer
  | WebSearch
  | PageReader,
  unknown,
  AgentStorage | UsageLedger | DisplayTranscript | DeviceSockets
>;
