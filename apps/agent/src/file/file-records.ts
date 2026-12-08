import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { Files } from "./files.ts";

export const fileRecordsOf = (files: Files["Service"]) =>
  files.list.pipe(
    Effect.map((stored): readonly LabelledRecord[] =>
      stored.map(({ fileId, name }) => ({ recordId: fileId, labels: [name] }))
    )
  );
