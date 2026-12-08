import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  driver: "durable-sqlite",
  schema: [
    "./src/personal-agent/storage-schema.ts",
    "./src/personal-agent/conversation-schema.ts",
    "./src/personal-agent/turn-progress-schema.ts",
    "./src/personal-agent/prefix-cache-schema.ts",
    "./src/receipt/receipt-undo-schema.ts",
    "./src/receipt/undo-message-schema.ts",
    "./src/preferences/preferences-schema.ts",
    "./src/cost-limit/cost-limit-schema.ts",
    "./src/proactive/proactive-schema.ts",
    "./src/schedule/schedule-open-loops-schema.ts",
    "./src/approval/pending-approvals-schema.ts",
    "./src/approval/grants-schema.ts",
    "./src/approval/outbox-schema.ts",
    "./src/mcp/mcp-schema.ts",
    "./src/tracing/trace-storage-schema.ts",
    "./src/personal-agent/forget-schema.ts",
    "./src/pairing/pairing-schema.ts",
    "./src/display-transcript/display-transcript-schema.ts",
    "./src/routine/routine-schema.ts",
    "./src/coaching/coaching-schema.ts",
  ],
  out: "./src/personal-agent/migrations",
});
