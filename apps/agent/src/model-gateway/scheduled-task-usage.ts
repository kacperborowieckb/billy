import { eq, or } from "drizzle-orm";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";
import { isUsageOfJobFrom } from "./usage-of-jobs.ts";

export const isScheduledTaskUsage = (
  database: AgentStorage["Service"]["database"]
) =>
  or(
    eq(modelUsage.task, "scheduled_task"),
    isUsageOfJobFrom(database, "schedule")
  );
