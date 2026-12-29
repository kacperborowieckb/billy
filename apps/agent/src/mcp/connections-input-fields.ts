import { Schema } from "effect";

import { connectionDescription } from "./mcp-tool-services.ts";

export const connectionField = Schema.String.pipe(
  Schema.annotate({ description: connectionDescription })
);
