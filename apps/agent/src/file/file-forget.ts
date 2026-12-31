import { and, inArray, isNotNull, sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { files } from "./file-schema.ts";

export const removeCaptionsOfForgottenTurns = Effect.fnUntraced(
  function* removeCaptionsOfForgottenTurns(eventIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    yield* database
      .update(files)
      .set({ caption: null })
      .where(
        and(
          isNotNull(files.caption),
          inArray(
            files.sourceEventId,
            sql`(SELECT value FROM json_each(${JSON.stringify(eventIds)}))`
          )
        )
      );
  }
);
