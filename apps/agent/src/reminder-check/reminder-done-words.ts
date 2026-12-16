import { Effect, Option } from "effect";

import { Redactor } from "../tracing/redactor.ts";
import { decodeSaidDone } from "./reminder-check-answer.ts";
import type { ReminderCheckInput } from "./reminder-check-input.ts";
import type { SaidDone } from "./reminder-checks.ts";

export const saidDoneByOwner = Effect.fnUntraced(function* saidDoneByOwner(
  { messages, ownerMessagesThrough }: ReminderCheckInput,
  proposed: unknown
) {
  const { redact } = yield* Redactor;
  return decodeSaidDone(proposed).pipe(
    Option.flatMap(({ message, words }) => {
      const reviewed = messages.get(message);
      const quoted = words.trim();
      return reviewed !== undefined &&
        redact(reviewed.event.text).includes(quoted)
        ? Option.some<SaidDone>({
            turnEventId: reviewed.turnEventId,
            words: quoted,
            ownerMessagesThrough,
          })
        : Option.none<SaidDone>();
    })
  );
});
