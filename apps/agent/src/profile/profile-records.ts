import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { Profile } from "./profile.ts";

export const profileRecordsOf = (profile: Profile["Service"]) =>
  profile.read.pipe(
    Effect.map((entries): readonly LabelledRecord[] =>
      entries.map(({ entryId, text }) => ({
        recordId: entryId,
        labels: [text],
      }))
    )
  );
